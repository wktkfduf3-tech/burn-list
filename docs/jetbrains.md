# JetBrains tools in Burn List

## IntelliJ IDEA 2025.3 (Python plugin)

The repository is an IDEA project (`.idea/`).

- `burnlist.iml` marks `pipeline/` as sources and `tests/` as tests.
- It excludes `.cache/` and `web/data/`, so the licensed GRID cache is never indexed and cannot be committed by accident.
- `misc.xml` binds the module to the project's Python interpreter.
- The shared inspection profile is `.idea/inspectionProfiles/Project_Default.xml`, so everyone who opens the project runs the same checks.

## Command-line formatter

IDEA's formatter ran from the command line over the pipeline, the Python tests and the page. Log: `intellij-format-run.txt`.

```
Formatting pipeline/extract.py...OK
Formatting pipeline/build.py...OK
Formatting tests/test_build.py...OK
Formatting tests/test_logic.mjs...Skipped, not supported.
Formatting web/index.html...OK
5 file(s) scanned.
4 file(s) formatted.
```

The free IDEA mode does not format JavaScript, so we do not claim IDEA formatted `web/*.js`.

## Command-line inspections (`inspect.bat`, project profile, `pipeline/`)

### First run

| Inspection | Where | Finding |
|---|---|---|
| Shadowing names | `build.py`, line 85 | the sort key `lambda g: ...` shadowed the loop variable `g` used a few lines below |
| Spelling | `extract.py`, `build.py` | short names: `etype`, `gids`, `opps`, `pname` |

### What we changed

- The sort key now reads `lambda row: row['started_at']`. Both test suites ran again and passed.
- The short names stay: each one is a local inside a few lines of code that explain it.

### Second run

| Inspection | Result |
|---|---|
| Shadowing names | none |
| Unresolved references | `zstandard` only: the IDE's own interpreter does not have it installed. The project declares it in `requirements.txt`. |
| Spelling | the same four short names. Left as they are. |

## Tests

```
node --test tests/test_logic.mjs   # 8 pass
python -m pytest tests             # 5 pass
```
