import { AsyncLocalStorage } from "node:async_hooks";
export const requestEffects = new AsyncLocalStorage<{ dispatch: boolean }>();
export function requestJobDispatch() {
  const scope = requestEffects.getStore();
  if (scope) scope.dispatch = true;
}
