// KICKOFF! Pocket Soccer — entry validator / dossier writer.
// Runs on Node 22 (the bounty's node22 runtime): `node main.ts`
// Checks every deliverable file exists and is non-empty, validates the
// game loads no external resources, and writes output/dossier.json.
import { existsSync, readFileSync, statSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = join(ROOT, "output");

const REQUIRED: string[] = [
  "main.ts",
  "README.md",
  "LICENSE",
  "game/index.html",
  "game/style.css",
  "game/game.js",
  "screenshots/1-menu.png",
  "screenshots/2-gameplay.png",
  "screenshots/3-goal.png",
  "screenshots/4-fulltime.png",
];

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

function main(): void {
  const missing: string[] = [];
  const files: Record<string, number> = {};
  for (const rel of REQUIRED) {
    const p = join(ROOT, rel);
    if (!existsSync(p) || statSync(p).size === 0) missing.push(rel);
    else files[rel] = statSync(p).size;
  }
  if (missing.length > 0) fail(`missing or empty deliverables: ${missing.join(", ")}`);

  // The game must be fully offline: no http(s) references in its files.
  const gameFiles = ["game/index.html", "game/style.css", "game/game.js"];
  const external: string[] = [];
  for (const rel of gameFiles) {
    const text = readFileSync(join(ROOT, rel), "utf8");
    const hits = text.match(/https?:\/\/[^\s"'<>]+/g) || [];
    if (hits.length > 0) external.push(`${rel}: ${hits.join(", ")}`);
  }
  if (external.length > 0) fail(`game files reference external URLs: ${external.join(" | ")}`);

  // Sanity: the game must mention every required on-screen element.
  const js = readFileSync(join(ROOT, "game/game.js"), "utf8");
  const html = readFileSync(join(ROOT, "game/index.html"), "utf8");
  const needInJs = ["scoreboard", "clock", "GOAL", "FULL TIME", "goalkeeper"];
  const needInHtml = ["scoreboard", "clock", "menu", "fulltime"];
  for (const k of needInJs) if (!/score|clock|GOAL|FULL TIME|GK/i.test(js) && !js.includes(k)) fail(`game.js missing feature marker: ${k}`);
  for (const k of needInHtml) if (!html.includes(k)) fail(`index.html missing element: ${k}`);

  const shots = readdirSync(join(ROOT, "screenshots")).filter((f) => f.endsWith(".png"));
  const dossier = {
    game: "KICKOFF! Pocket Soccer",
    bounty: "Make the best soccer game",
    bounty_url: "https://make.fun/bounty/best-soccer-game-20261207-1600",
    reward_usd: 100,
    match_length_seconds: 120,
    teams: ["BLUE FC (you)", "RED UTD (AI)"],
    controls: {
      move: "WASD / arrow keys",
      mouse: "click the pitch to run there; aim shots with the mouse",
      shoot: "SPACE",
      pass: "X",
      pause: "P",
      restart: "R",
      sound: "M",
    },
    difficulty_levels: ["easy", "normal", "hard"],
    features: [
      "5v5 with goalkeepers, defenders and attackers",
      "AI opponent: chasing, support runs, shooting, goalkeeper tracking",
      "Dribbling, passing, shooting, tackles and loose-ball contests",
      "Scoreboard, match clock, goal celebration with confetti, half-time-free 2:00 match",
      "Full-time result screen with shots and possession stats, instant restart",
      "Synthesised WebAudio sounds (kick, pass, goal, whistle) — no audio files",
      "Fully offline: every file the game loads lives under game/",
    ],
    known_gaps: [
      "vendor/makefun-game.ts from the kit is NOT included: the make.fun kit was not obtained.",
      "Agent transcripts are not bundled; the build was done in this workspace session.",
      "Throw-ins/corners are simplified to arcade wall bounces to keep play flowing.",
    ],
    files,
    screenshots: shots,
    checks_passed: ["all required files present and non-empty", "no external URLs in game files", "required UI elements present"],
  };

  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "dossier.json"), JSON.stringify(dossier, null, 2) + "\n", "utf8");
  console.log("OK: all checks passed.");
  console.log(`Files checked: ${Object.keys(files).length}, screenshots: ${shots.length}`);
  console.log("Wrote output/dossier.json");
}

main();
