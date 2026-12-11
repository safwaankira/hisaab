// Writes the system prompt the server sends to the model, generated from the
// component library by OpenUI. Run by `npm run build`.
import { writeFileSync } from "node:fs";
import { library, promptOptions } from "../src/library";

const prompt = library.prompt(promptOptions);
writeFileSync(new URL("../netlify/functions/prompt.json", import.meta.url), JSON.stringify({ prompt }, null, 2));
console.log("prompt.json written:", prompt.length, "chars");
