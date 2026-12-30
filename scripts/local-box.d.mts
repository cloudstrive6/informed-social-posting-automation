import type {Reply} from '../src/flat/agent.js';
export function requestLocal(task:unknown,token:string,key:string,env:NodeJS.ProcessEnv):Promise<Reply<unknown>>;
