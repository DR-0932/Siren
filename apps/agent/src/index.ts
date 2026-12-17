// index.ts
export async function runResumeAgent(input: ResumeInput) {
  const sbx = await createSandbox();
  try {
    return await runLoop(sbx, input);
  } finally {
    await sbx.kill();
  }
}