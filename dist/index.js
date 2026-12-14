import { join, resolve } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
//#region src/shared/contract.ts
/**
* The group document: the only state this plugin owns.
*
* It is a plugin-private virtual layer over the official Workspace registry —
* records, sessions, and the archive/pin sets are never touched. Both halves
* import these declarations, so the wire shape and its validation cannot drift
* between the Host route that stores it and the Client that edits it.
*
* Ids stay plain strings here: this is JSON on the wire and on disk, and the
* branded runtime types belong to the packages that mint them.
*/
/** Absolute route the Host half registers and the Client half reads and writes. */
const GROUP_ROUTE = "/api/workspace-organize";
/** File name inside `$DSH_HOME/storages`. */
const GROUP_STORAGE_FILE = "workspace-organize-groups.json";
/** The document a fresh install starts from. */
function emptyGroupDocument() {
	return {
		version: 1,
		groups: []
	};
}
/** A non-empty string no longer than `limit` characters. */
function isBoundedId(value, limit) {
	return typeof value === "string" && value.length > 0 && value.length <= limit;
}
/**
* Validate and normalize one group document from the wire or from disk.
*
* Unknown extra fields are dropped, so a document written by a later version
* still loads; a malformed one is rejected whole rather than partially applied.
*
* One normalization is worth naming: a Workspace may appear at most once in the
* document, because a Workspace lives in one group. A repeated member is dropped
* rather than rejected whole — the same treatment an unknown field gets — so a
* hand-edited file with a stray duplicate still opens.
* @param raw - parsed JSON body or file content.
* @returns the normalized document, or `null` when the shape is invalid.
*/
function normalizeGroupDocument(raw) {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
	const groups = raw.groups;
	if (!Array.isArray(groups) || groups.length > 200) return null;
	const seenIds = /* @__PURE__ */ new Set();
	const placed = /* @__PURE__ */ new Set();
	const out = [];
	let total = 0;
	for (const group of groups) {
		if (group === null || typeof group !== "object" || Array.isArray(group)) return null;
		const { id, name, workspaceIds } = group;
		if (!isBoundedId(id, 128) || typeof name !== "string" || name.length > 200) return null;
		if (seenIds.has(id)) return null;
		seenIds.add(id);
		if (!Array.isArray(workspaceIds) || workspaceIds.length > 500) return null;
		const members = [];
		for (const member of workspaceIds) {
			if (!isBoundedId(member, 128)) return null;
			if (placed.has(member)) continue;
			placed.add(member);
			members.push(member);
		}
		total += members.length;
		if (total > 2e3) return null;
		out.push({
			id,
			name,
			workspaceIds: members
		});
	}
	return {
		version: 1,
		groups: out
	};
}
//#endregion
//#region src/host/request.ts
/**
* Whether a write request comes from the same origin as the page that serves
* this route.
*
* Browsers always attach `Sec-Fetch-Site` (modern) or `Origin`; a cross-site
* browser write therefore carries one and is refused unless it names this Host.
* A request carrying neither is not a browser form/JSON POST, and the desktop
* shell uses exactly that shape: its authenticated reverse proxy strips both
* headers before forwarding `/api/*` to this server. Refusing them made every
* save from the desktop app a 403 while reads (which have no fence) kept working.
* Either way the boundary is the Host's bind address, not this function: a Host
* serving a LAN address accepts header-less writes from that network too.
* @param req - incoming request.
* @returns whether the write may proceed.
*/
function sameOriginWrite(req) {
	const site = req.headers["sec-fetch-site"];
	if (typeof site === "string") return site === "same-origin" || site === "none";
	const origin = req.headers.origin;
	if (typeof origin === "string") try {
		return new URL(origin).host === req.headers.host;
	} catch {
		return false;
	}
	return true;
}
/**
* A body past {@link MAX_DOCUMENT_BYTES}, as distinct from a stream failure.
*
* The route has to tell the two apart: only a cap refusal is a `413` on a
* connection it must close itself, while a broken stream is not a fact about the
* body's size and belongs to the ordinary 500 path, where it is logged.
*/
var BodyTooLargeError = class extends Error {
	name = "BodyTooLargeError";
};
/**
* Whether one body-read failure is the size cap rather than a stream failure.
* @param error - what `readBody` rejected with.
* @returns whether the body exceeded the cap.
*/
function isBodyTooLarge(error) {
	return error instanceof BodyTooLargeError;
}
/**
* Read one request body with the byte cap.
*
* An oversize body stops the read and leaves the request paused rather than
* destroyed: the route answers `413` on that same socket and closes it once the
* answer is out, which it could not do on a connection this function had already
* torn down.
* @param req - incoming request.
* @returns the decoded body.
* @throws {BodyTooLargeError} when the body exceeds {@link MAX_DOCUMENT_BYTES};
* the caller owns the connection from then on.
* @throws the stream's own error when reading the body fails.
*/
function readBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		let refused = false;
		req.on("data", (chunk) => {
			if (refused) return;
			size += chunk.length;
			if (size > 2097152) {
				refused = true;
				req.pause();
				reject(new BodyTooLargeError("body too large"));
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => {
			if (!refused) resolve(Buffer.concat(chunks).toString("utf8"));
		});
		req.on("error", (error) => {
			if (!refused) reject(error);
		});
	});
}
//#endregion
//#region src/host/storage.ts
/**
* Where the group document lives, and how one copy of it is read and written.
*
* The file sits in `$DSH_HOME/storages`, the directory the workspace domain
* itself uses, and every write commits through a temporary file and a rename so
* a half-written document can never be the one a reload reads back.
*/
/**
* Expand the one tilde prefix the harness accepts in a configured path.
* @param path - configured path, possibly starting with `~`, `~/`, or `~\`.
* @returns the expanded path, or the input unchanged when it has no prefix.
*/
function expandHomePath(path) {
	if (path === "~") return homedir();
	if (path.startsWith("~/") || path.startsWith("~\\")) return join(homedir(), path.slice(2));
	return path;
}
/**
* Resolve the DeepSeek Harness home exactly as the rest of the Host does
* (`@deepseek-ai/dsh-home-paths`' `resolveDshHome`).
*
* Reading `DSH_HOME` raw would diverge in three ways that matter here: a blank
* override would resolve this plugin's storage to a `storages` directory under
* the process cwd instead of `~/.dsh`, a `~/…` override would be taken
* literally and create a directory named `~`, and a relative one would keep
* depending on the cwd. The document would then land outside the tree every
* other DSH component reads, and look lost.
* @param env - environment to read; defaults to the process environment.
* @returns the absolute harness home.
*/
function resolveDshHome(env = process.env) {
	const configured = env.DSH_HOME;
	return resolve(configured !== void 0 && configured.trim().length > 0 ? expandHomePath(configured) : join(homedir(), ".dsh"));
}
/**
* Read and validate one stored group document.
*
* A missing file is a fresh install and reads as an empty document. Any other
* failure — an unreadable file, malformed JSON, or a shape the validator
* rejects — is thrown: answering "empty" there would let the Client discard its
* localStorage mirror and show an installation with no groups.
* @param file - absolute path of the stored document.
* @returns the normalized document.
* @throws when the file exists but cannot be read or validated.
*/
async function readStoredDocument(file) {
	let text;
	try {
		text = await readFile(file, "utf8");
	} catch (error) {
		if (error.code === "ENOENT") return emptyGroupDocument();
		throw error;
	}
	const doc = normalizeGroupDocument(JSON.parse(text));
	if (doc === null) throw new Error("stored group document is invalid");
	return doc;
}
/**
* Commit one document through a temporary file and a rename.
*
* The rename is the commit point: a reader either sees the previous document or
* this one, never a partial write.
* @param dir - directory the document belongs in; created when absent.
* @param file - absolute path of the stored document.
* @param doc - the document to store.
*/
async function writeStoredDocument(dir, file, doc) {
	await mkdir(dir, { recursive: true });
	const tmp = `${file}.${String(process.pid)}.tmp`;
	await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
	await rename(tmp, file);
}
//#endregion
//#region src/index.ts
/** Activation waits for the web carrier so the route registers on first boot. */
const inject = ["webServer"];
/**
* Plugin apply: register the route and return its disposer.
* @param ctx - Host Cordis context.
* @returns route disposer.
*/
function apply(ctx) {
	const webServer = ctx.get("webServer");
	if (webServer === void 0) {
		ctx.logger.warn("workspace-organize: webServer service is unavailable; groups stay browser-local");
		return;
	}
	const home = resolveDshHome();
	const dir = join(home, "storages");
	const file = join(dir, GROUP_STORAGE_FILE);
	let cache;
	const readDoc = async () => {
		if (cache !== void 0) return cache;
		cache = await readStoredDocument(file);
		return cache;
	};
	let tail = Promise.resolve();
	const enqueueWrite = (doc) => {
		const run = tail.then(() => writeStoredDocument(dir, file, doc));
		tail = run.catch(() => void 0);
		return run;
	};
	const handler = async (req, res) => {
		const reply = (code, body) => {
			res.statusCode = code;
			res.setHeader("content-type", "application/json; charset=utf-8");
			res.setHeader("cache-control", "no-store");
			if (req.method === "HEAD") {
				res.end();
				return;
			}
			res.end(JSON.stringify(body));
		};
		try {
			if (req.method === "GET" || req.method === "HEAD") {
				reply(200, await readDoc());
				return;
			}
			if (req.method !== "POST") {
				reply(405, { error: "method not allowed" });
				return;
			}
			if (!sameOriginWrite(req)) {
				reply(403, { error: "cross-origin write refused" });
				return;
			}
			let body;
			try {
				body = await readBody(req);
			} catch (error) {
				if (!isBodyTooLarge(error)) throw error;
				res.setHeader("connection", "close");
				res.once("finish", () => req.destroy());
				reply(413, { error: "body too large" });
				return;
			}
			let raw;
			try {
				raw = JSON.parse(body);
			} catch {
				reply(400, { error: "invalid json body" });
				return;
			}
			const doc = normalizeGroupDocument(raw);
			if (doc === null) {
				reply(400, { error: "invalid group document" });
				return;
			}
			await enqueueWrite(doc);
			cache = doc;
			reply(200, doc);
		} catch (error) {
			ctx.logger.warn(`workspace-organize: ${req.method ?? "GET"} ${GROUP_ROUTE} failed: ${String(error)}`);
			reply(500, { error: "internal error" });
		}
	};
	const route = {
		kind: "exact",
		path: GROUP_ROUTE,
		handler,
		auth: "anonymous"
	};
	return webServer.register(route);
}
//#endregion
export { apply, inject };

//# sourceMappingURL=index.js.map