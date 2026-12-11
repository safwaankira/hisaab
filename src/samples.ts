// Example chats people can try with one tap. If the live model is off, the app
// plays the reply in recorded.json, which scripts/record.mjs captured from the
// live model with the same system prompt.
import recorded from "./recorded.json";

export type Sample = { label: string; text: string; recorded: string; followUps?: Record<string, string> };

const texts: { label: string; text: string }[] = [
  {
    label: "Goa trip",
    text: `ok so goa hisaab 🙏
rahul paid 2400 for the airport cab, all 4 of us
i paid dinner at brittos 3600 but priya didnt come she was sleeping
aman booked the villa 9000
scooty rent 1600 priya paid, only her and aman rode
beers 1250 rahul`,
  },
  {
    label: "Flat, this month",
    text: `flat 302 november
wifi 1179 - sneha
maid 3000 - karthik
electricity 2840 - me (ac was only in karthik and my rooms so split that 2 ways)
groceries bigbasket 4210 sneha
gas cylinder 1103 karthik
whats the damage`,
  },
  {
    label: "Office lunch",
    text: `team lunch at paradise biryani, I put 5460 on my card for me, farhan, divya and meenal. joseph ordered separately and paid his own 440 in cash. who owes me what`,
  },
];

const saved = recorded.samples as Record<string, { recorded: string; followUps: Record<string, string> }>;
export const samples: Sample[] = texts.map((t) => ({ ...t, recorded: saved[t.label]?.recorded ?? "", followUps: saved[t.label]?.followUps ?? {} }));
export const recordedFrom: string = recorded.source;
