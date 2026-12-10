export class UsageHold extends Error {}
export type Receipt = (outcome:"ok"|"transient")=>Promise<void>;
export function charge(provider:string,identity:unknown,env?:NodeJS.ProcessEnv):Promise<Receipt|undefined>;
