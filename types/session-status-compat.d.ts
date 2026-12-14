/**
 * DSH 0.2.2 stand-in for the package that hosts the Session status hook from
 * 0.2.3 on.
 *
 * On 0.2.2 the hook is declared by `@deepseek-ai/dsh-client-ui-session/client`,
 * which the source imports anyway. Under 0.3.0 the real package supplies the
 * augmentation and this empty declaration merges into it, which TypeScript
 * accepts; under 0.2.2 it is the whole module, so the import still resolves.
 */
declare module '@deepseek-ai/dsh-client-ui-session-status/client' {}
