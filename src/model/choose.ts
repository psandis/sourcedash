import type { Messages, ModelRules, ModelSettings } from "../config/types.ts";
import { fill } from "../text/fill.ts";
import { findModels, type Model, type World } from "./model.ts";

/** What the person must do before a service can be used */
export const howToStart = (id: string, { keyVariable, setup, url = "" }: ModelSettings, model: Model, messages: Messages): string =>
  model.needs && keyVariable ? fill(messages.needsKey, { id }) : (setup ?? fill(messages.notAnswering, { url }));

/**
 * The model that the person names: a service, or a service and a model of it.
 * Without a name the one chosen with "use", or else the first ready service.
 * A model on this computer can take all its memory, so it is used only when named.
 */
export async function chooseModel(rules: ModelRules, messages: Messages, world: World, named?: string): Promise<Model> {
  const wanted = named ?? rules.start;
  if (wanted === undefined) {
    const ready = (await findModels(rules, messages, world)).filter((model) => model.ready);
    if (ready.length === 0) throw new Error(messages.noneReady);
    const away = ready.find((model) => !model.here);
    if (!away) throw new Error(fill(messages.onlyHere, { ids: ready.map(({ id }) => id).join(", ") }));
    return away;
  }
  const cut = wanted.indexOf("/");
  const service = cut < 0 ? wanted : wanted.slice(0, cut);
  const name = cut < 0 ? "" : wanted.slice(cut + 1);
  if (!Object.hasOwn(rules.models, service)) throw new Error(fill(messages.unknownModel, { id: wanted, ids: Object.keys(rules.models).join(", ") }));

  const settings = rules.models[service];
  // Only this service is asked. One that has a usual model gets the named one instead of it.
  const own = settings.name && name ? { ...settings, name } : settings;
  const found = await findModels({ ...rules, models: { [service]: own } }, messages, world);
  const ready = found.filter((model) => model.ready);
  if (ready.length === 0) throw new Error(fill(messages.notReady, { id: service, how: howToStart(service, settings, found[0], messages) }));
  if (own.name) return ready[0];
  const exact = ready.find(({ id }) => id === wanted);
  if (exact) return exact;
  if (!name && ready.length === 1) return ready[0];
  throw new Error(fill(messages.whichModel, { id: service, ids: ready.map(({ id }) => id).join(", ") }));
}
