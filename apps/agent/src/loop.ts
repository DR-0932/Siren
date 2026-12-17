// Agent loop: send messages to the LLM, dispatch tool calls, and repeat.
// tools/index.ts
export const tools = [
  { type: "function", function: {
      name: "run_command",
      description: "Run a shell command in the sandbox",
      parameters: { type: "object",
        properties: { cmd: { type: "string" } }, required: ["cmd"] } } },
  // write_file, render_pdf, render_docx, submit_resume ...
];

export async function runTool(sbx: Sandbox, name: string, args: any) {
  switch (name) {
    case "run_command": {
      const r = await sbx.commands.run(args.cmd);
      return r.stdout + r.stderr;
    }
    case "write_file":
      await sbx.files.write(args.path, args.content);
      return "ok";
    // ...
  }
}