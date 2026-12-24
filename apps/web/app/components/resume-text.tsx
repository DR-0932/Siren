export type TextRun = { text: string; url?: string };

// Render the same links as the PDF. Legacy drafts still have plain text fields.
export function ResumeText({ text, runs }: { text: string; runs?: TextRun[] }) {
  if (!runs?.length || runs.map((run) => run.text).join("") !== text)
    return text;

  return runs.map((run, index) => {
    if (!run.url || !/^(https?:\/\/|mailto:)/i.test(run.url)) return run.text;
    return (
      <a
        key={index}
        href={run.url}
        target="_blank"
        rel="noopener noreferrer"
        title={run.url}
        className="text-[#075aa5] underline underline-offset-2 hover:text-[#00386b]"
      >
        {run.text}
      </a>
    );
  });
}
