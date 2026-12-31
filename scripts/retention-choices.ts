import { guidance } from "../src/flat/retention-choice.js";
for (const kind of ["short","long"] as const) console.log(JSON.stringify(guidance("data",kind)));
