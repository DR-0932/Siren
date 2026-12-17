import { writeFileSync } from "fs";
import { generateResume } from "./agent";

const input = {
  targetRole: "AI Application Engineer proficient in python",
  name: "Test User",
  about: "Fullstack dev, 1 year experience...",
  projects: ["backpack excahnge clone, voice AI"],
  skills: ["TypeScript", "Next.js"],
};

const resume = await generateResume(input);
writeFileSync("output.json", JSON.stringify(resume, null, 2));
console.log(resume);