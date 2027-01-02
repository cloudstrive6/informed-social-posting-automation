export class UsageHold extends Error {}
export class CoolingLimit extends UsageHold { until: number; constructor(until: number) }
export type Receipt = (outcome:"ok"|"transient")=>Promise<void>;
export interface Cooldown { until: number; kind: "limit" | "held" }
export interface AiBudget { shares: Record<string, number>; unknownLimitCooldownHours: number; slotGiveUpAfter?: number; oneOff?: unknown }
export const ONE_OFF_MOST: number;
export function oneOffExtra(budget:AiBudget|undefined,workflow:string|undefined,day:string,finishOnly:unknown):number;
export const LIMIT: number;
export function charge(provider:string,identity:unknown,env?:NodeJS.ProcessEnv):Promise<Receipt|undefined>;
export function loadBudget(root?:string):AiBudget;
export function workflowOf(env?:NodeJS.ProcessEnv,budget?:AiBudget):string;
export function resetFrom(message:unknown,now:number,hours:number):number;
export function reserve(store:unknown,key:string,clock?:()=>number,backoff?:(ms:number)=>Promise<unknown>,ctx?:{workflow?:string;budget?:AiBudget;finishOnly?:boolean}):Promise<{id:string;used:number;reason:string}>;
export function setCooldown(store:unknown,until:number,kind:"limit"|"held",clock?:()=>number,backoff?:(ms:number)=>Promise<unknown>):Promise<Cooldown>;
export function currentCooldown(store:unknown,clock?:()=>number):Promise<Cooldown|undefined>;
export function coolingNow(env?:NodeJS.ProcessEnv,request?:typeof fetch,clock?:()=>number):Promise<Cooldown|undefined>;
export function chargeHero(identity:unknown,env?:NodeJS.ProcessEnv):Promise<Receipt|undefined>;
export function cloudV3(env:NodeJS.ProcessEnv):boolean;
export function cloudWorker(env:NodeJS.ProcessEnv):boolean;
export function cloudHero(env:NodeJS.ProcessEnv):boolean;
export function localV3(env:NodeJS.ProcessEnv):boolean;
export function localHero(env:NodeJS.ProcessEnv):boolean;
export function roomNow(env?:NodeJS.ProcessEnv,request?:typeof fetch,clock?:()=>number):Promise<number|undefined>;
export function noteLimit(kind:"limit"|"held",message?:unknown,env?:NodeJS.ProcessEnv,request?:typeof fetch,clock?:()=>number):Promise<Cooldown|undefined>;
export function dayOf(now: number | Date): string;
export function record(store: unknown, id: string, outcome: "ok" | "transient"): Promise<void>;
