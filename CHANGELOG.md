# Live Status Console

## 0.1.14

- A cloud session shows also in a session that took it over and writes to it, and where the word that it was opened came in the middle of a turn.
- The meter works on a plan without the 5-hour limit: the weekly figure goes on, and an old 5-hour figure is not shown.

## 0.1.13

- Each figure has a small letter for its model: o Opus, s Sonnet, h Haiku, f Fable; n Neon, a Astra, s Sol.

## 0.1.12

- A background command leaves the list when it is over, also where another runs in the same folder or it was started again.
- Under the lead's bar a line of blocks, one for each step of the road map's phase under way: green done, orange in hand, grey ahead.
- Commands whose description begins with "Wait for" or "Watch" have no row.

## 0.1.11

- A Gemini or Codex run is listed once, and only in the session that started it.
- Commands are remembered by a code, never by their words; what earlier versions kept is removed.
- A plan, road map or changelog is read only where it lies in the project, also behind a link.
- The meter counts only what the cloud tools answered, copes with half-written logs, and follows `CLAUDE_CONFIG_DIR`.
- The percentage in the header is the lead's own bar; agents past the eighth count too.

## 0.1.10

Forked from Claude Live Status 1.11.1. New, for the terminal: cards with bars and figures, the terminal's task list as steps, model and effort, background commands, Gemini and Codex runs, cloud sessions, the last pictures, progress from the project's plan file, and a meter for what a limit costs. New settings: `agentNotes`, `timeEstimates`, `roundMarks`, `usageMeter`, `usageCostFile`.

What follows is the original's own changelog.

# Changelog

[Deutsch](#deutsch)

## 1.11.1 (2026-12-28)

- **Better (Windows):** a large folder is looked through less often for pictures, as on a Mac, and so takes far less of the processor.

## 1.11.0 (2026-12-28)

- **Changed (Windows and Mac):** the picture card now shows in every project, also without git or Unreal; where there is no picture it says so. The home folder itself and whole drives are not searched.
- **Fixed:** after a change to a folder without pictures, those of the folder before no longer stay.
- **Better (Mac):** a large folder is looked through less often.
- Linux is unchanged.

## 1.10.1 (2026-12-28)

- **Fixed (Windows):** the cards now fit the panel at any width. They were a little too wide, so that text could be cut off at the right, and on a very wide panel they stopped at 720 pixels.
- **Better (Windows):** the margins at the left and the right of the cards are now narrow and equally wide, and the small arrows stand on the card.
- Mac and Linux are unchanged.

## 1.10.0 (2026-12-28)

The plugin now has full Mac support.

- **New (Mac):** project pictures now show on a Mac too.
- **Fixed (Mac):** on a very wide panel the cards no longer stop at 720 pixels.
- Windows and Linux are unchanged.

## 1.9.2 (2026-12-28)

- **Fixed (Mac):** the cards left a wide gap to the right edge of the panel. Windows and Linux are unchanged.

## 1.9.1 (2026-12-28)

- **Fixed:** an agent that ended while the plugin was reloading stayed "at work" in the panel for ever, and the tone at the end of a task stayed silent. The panel now checks its list against the agents that really run, after each reload and with each new task.
- **Fixed:** a tool call that ended unheard no longer counts as running in the next task.
- **Faster:** the road map file is no longer looked for after calls that only read or search.
- Tidied up: less duplicate code, no more type warnings, and a new test for the first fix.

## 1.9.0 (2026-12-28)

- **Removed:** the file tree with its "Files" pane, the command `/filetree` and all of its settings. The panel never needed it. If you want it, install [filetree](https://github.com/data-goblin/claude-code-filetree) by Kurt Buhler.

---

## Deutsch

### 1.11.1 (28.12.2026)

- **Besser (Windows):** Ein großer Ordner wird seltener nach Bildern durchsucht, wie auf dem Mac, und braucht dadurch viel weniger Rechenleistung.

### 1.11.0 (28.12.2026)

- **Geändert (Windows und Mac):** Die Bildkarte erscheint jetzt in jedem Projekt, auch ohne Git oder Unreal; gibt es kein Bild, steht das dort. Der Benutzerordner selbst und ganze Laufwerke werden nicht durchsucht.
- **Behoben:** Nach einem Wechsel in einen Ordner ohne Bilder bleiben die des vorigen Ordners nicht mehr stehen.
- **Besser (Mac):** Ein großer Ordner wird seltener durchsucht.
- Unter Linux ändert sich nichts.

### 1.10.1 (28.12.2026)

- **Behoben (Windows):** Die Karten passen jetzt bei jeder Breite ins Panel. Sie waren etwas zu breit, dadurch konnte rechts Text abgeschnitten werden, und bei sehr breitem Panel blieben sie bei 720 Pixeln stehen.
- **Verbessert (Windows):** Der Rand links und rechts der Karten ist jetzt schmal und gleich breit, und die kleinen Pfeile stehen auf der Karte.
- Unter Mac und Linux ändert sich nichts.

### 1.10.0 (28.12.2026)

Das Plugin hat jetzt volle Mac-Unterstützung.

- **Neu (Mac):** Projektbilder gibt es jetzt auch auf dem Mac.
- **Behoben (Mac):** Bei sehr breitem Panel bleiben die Karten nicht mehr bei 720 Pixeln stehen.
- Unter Windows und Linux ändert sich nichts.

### 1.9.2 (28.12.2026)

- **Behoben (Mac):** Zwischen den Karten und dem rechten Rand des Panels blieb eine breite Lücke. Unter Windows und Linux ändert sich nichts.

### 1.9.1 (28.12.2026)

- **Behoben:** Ein Agent, der während des Neuladens fertig wurde, blieb im Panel für immer „aktiv“, und der Ton am Ende einer Aufgabe blieb aus. Das Panel gleicht seine Liste jetzt nach jedem Neuladen und bei jeder neuen Aufgabe mit den wirklich laufenden Agenten ab.
- **Behoben:** Ein Werkzeugaufruf, dessen Ende das Panel nicht mitbekam, zählt in der nächsten Aufgabe nicht mehr als laufend.
- **Schneller:** Nach Aufrufen, die nur lesen oder suchen, wird nicht mehr nach der Fahrplan-Datei gesucht.
- Aufgeräumt: weniger doppelter Code, keine Typwarnungen mehr und ein neuer Test für den ersten Fehler.

### 1.9.0 (28.12.2026)

- **Entfernt:** der Dateibaum mit seinem Reiter „Files“, der Befehl `/filetree` und alle seine Einstellungen. Das Panel hat ihn nie gebraucht. Wer ihn möchte, installiert [filetree](https://github.com/data-goblin/claude-code-filetree) von Kurt Buhler.
