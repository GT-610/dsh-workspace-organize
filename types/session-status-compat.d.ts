/**
 * DSH 0.2.2 stand-in for the package that hosts the Session status hook from
 * 0.2.3 on.
 *
 * On 0.2.2 the `useSessionStatus` standard prop and the status types are
 * declared by `@deepseek-ai/dsh-client-ui-session/client`, which the shared
 * source imports anyway. From 0.2.3 they move to
 * `@deepseek-ai/dsh-client-ui-session-status/client`, and `ui-session` stops
 * declaring the hook.
 *
 * The source therefore imports both specifiers for their type side effects and
 * reads the status only through {@link "../src/client/select.ts"}'s structural
 * types. Against 0.3.0 the real package supplies the augmentation and this
 * declaration merges into it as an empty body, which TypeScript accepts; against
 * 0.2.2 it is the whole module, so the import still resolves.
 */
declare module '@deepseek-ai/dsh-client-ui-session-status/client' {}
