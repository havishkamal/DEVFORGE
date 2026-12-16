# Beginner guide

A **repository** is an online project folder. A **commit** is a saved change.
A **workflow** is a list of jobs GitHub runs for you. Do one step at a time.

## Step 1: Unzip

Right-click `devforge.zip`, choose **Extract All** (Windows) or double-click (Mac).
Open the `devforge` folder. You should see `action.yml`, `README.md`, `tools` and more.

Some names start with a dot (`.github`, `.devforge.yml`, `.gitignore`). On a Mac press
**Cmd + Shift + .** to show them.

## Step 2: Create the repository

1. Sign in at github.com. Click **+** (top right), then **New repository**.
2. Name: `DevForge`. Choose **Public**.
3. Leave README, .gitignore and licence **off**.
4. Click **Create repository**.

## Step 3: Upload

1. On the new page click **uploading an existing file**.
2. Open the `devforge` folder, select **everything inside it** (Ctrl+A or Cmd+A),
   and drag it onto the page. Drag the contents, not the outer folder.
3. Wait for the list to finish. Type `Add DevForge 1.0.0` and click **Commit changes**.

Use a computer, not a phone, because folders must be kept.

## Step 4: Check the structure

The front page must show: `.github`, `docs`, `examples`, `fixtures`, `shared`, `src`,
`tests`, `tools`, `action.yml`, `README.md`, `package.json`.

- **You only see a `devforge` folder:** you dragged the outer folder. Delete the
  repository (Settings, bottom of page) and repeat Steps 2 and 3.
- **`.github` is missing:** click **Add file**, **Create new file**, type
  `.github/workflows/devforge-check.yml`, paste the text of that file, and commit.

## Step 5: Run it

1. Open the **Actions** tab. If asked, enable workflows.
2. Click **DevForge check** on the left, then **Run workflow**, then the green button.
3. Refresh after a minute or two and click the run.

## Step 6: Read the result

- Two green ticks (`tests`, `self-check`) mean it works.
- On the run page, scroll down to see the **DevForge report** with five sections.
- At the bottom, **devforge-report** is a download of the report files.
- A new failure listed by FailureVault is expected: it reads a sample log.

**If something is red:** click the red job, open the red step, copy the last 30 lines
and send them to Claude with the words "DevForge run failed". Never paste passwords
or tokens.

## Step 7: Publish

Only after Step 6 is green. Follow [docs/MARKETPLACE.md](docs/MARKETPLACE.md).
