# Folio Studio

An isolated, local UI study for Folio. From this directory run `node serve.mjs`
and open http://127.0.0.1:8100. No install or build required.

Browsing the interface, typing and choosing documents stay local to this page.
To generate or revise a draft, run `pnpm agent` from the repository root in
another terminal. The preview forwards only job requests to 127.0.0.1:8000.
Submitting uses the real agent, DeepSeek API and existing data storage policies,
including any contact preferences you explicitly opt into. The preview has its own
origin and draft key. Stop with Ctrl+C. The existing app is unchanged.

## Design ideas

- **Two input channels.** Each dark metal dial opens a file picker. The cream keys
  give text and file entry equal weight. A lit lamp and pointer distinguish a loaded input.
- **An honest analog meter.** It moves from 0 to 1 to 2 with the number of supplied
  inputs. It never implies an uncalculated fit score. Orange marks the primary action.
- **Desk and paper.** The charcoal console surrounds a warm, readable white document.
  Review tabs act like selector switches. The document export uses the existing PDF renderer.
- **Small screens.** Both inputs stay visible side by side. The output meter and
  action move to their own row. No dial dragging or hover interaction is required.

The supplied photograph is included unmodified in the guide. Fonts and interaction
logic are local copies from this project. No files in the existing apps are linked
or modified by the design study.
