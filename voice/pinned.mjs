// Downloads are taken from one fixed, named version of each model, never from "whatever is newest today":
// what was tested is what every computer gets, and a later change to the model's page cannot reach an install.
// The files still land in the same folders, so a model that is already on disk is used as it is.
export function pinTo(env, model, revision) {
  if (!/^[0-9a-f]{40}$/.test(String(revision ?? ''))) return // no version named (your own model): as before
  const inner = env.fetch ?? fetch
  env.fetch = (url, ...rest) => inner(typeof url === 'string' || url instanceof URL ? pinned(String(url), model, revision) : url, ...rest)
}
export const pinned = (url, model, revision) => !/^[0-9a-f]{40}$/.test(String(revision ?? '')) ? url : url.replace(`huggingface.co/${model}/resolve/main/`, `huggingface.co/${model}/resolve/${revision}/`)
