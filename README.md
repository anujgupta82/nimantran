# Nimantran

**Convert meeting invites on WhatsApp to calendar invites on email.**

Meeting invites often come as WhatsApp messages or forwarded PDFs, not as calendar invites. So they never show up in your calendar, and you have to type every meeting in by hand or risk missing it. Nimantran fixes that: paste the message, and the meeting lands in your calendar.

**The idea behind it:** keep it simple, private and in your hands. Nimantran reads the message on your own Mac using fixed rules (no AI, nothing uploaded anywhere), shows you what it understood so you can correct it, and only then sends the invite from your own email.

*Nimantran (निमंत्रण) means "invitation".*

![Nimantran: paste on the left, check on the right, send](docs/screenshots/2-details-filled.png)

---

## What you need

- **A Mac.** Nimantran is built for macOS for now.
- **The Mail app on your Mac, with your email account added** (this could be any email account with which you are comfortable sending calendar invites to yourself, for example Gmail or your office email). Nimantran sends each invite through Mail, from the account you choose.
- **Node.js** (free). Setup step 2 shows how to get it.
- **About 15 minutes**, one time only.

---

## Setup

Open each step, do what it says, then go to the next one.

<details>
<summary><b>Step 1 – Make sure your email account is in Mail</b></summary>

1. Open the **Mail** app (it's in your Dock or in Applications).
2. At the top of the screen, click **Mail → Settings…**, then click **Accounts**.
3. You should see your email account (Gmail, office email, …) in the list on the left.
4. If it's not there, click the **+** button at the bottom left and follow the steps to add it.

You can close Mail after this.

</details>

<details>
<summary><b>Step 2 – Install Node.js</b></summary>

Nimantran needs a free program called Node.js to run.

1. Go to **https://nodejs.org**.
2. Click the big download button marked **LTS**. A file ending in `.pkg` is downloaded.
3. Open that file. Click **Continue**, **Continue**, **Agree**, **Install**. Type your Mac password when asked. Click **Close** at the end.

**Check that it worked:**

1. Open the **Terminal** app: press **Command + Space**, type **Terminal**, press **Return**. A window with text appears.
2. Type this and press **Return**:
   ```
   node -v
   ```
3. You should see something like `v24.11.1`. Any number of 20 or more is fine.

</details>

<details>
<summary><b>Step 3 – Download Nimantran</b></summary>

1. On this page (at the top), click the green **Code** button, then **Download ZIP**.
2. Open your **Downloads** folder in Finder.
3. If you see **nimantran-main.zip**, double-click it. A folder called **nimantran-main** appears.
   (If you already see the folder **nimantran-main**, your browser unzipped it for you. Nothing to do.)

</details>

<details>
<summary><b>Step 4 – Install it (one command)</b></summary>

1. In **Terminal**, copy and paste this line, then press **Return**:
   ```
   bash ~/Downloads/nimantran-main/scripts/install.sh
   ```
   > If your folder has a different name (for example `nimantran-main 2`), type `bash ` (with a space), then drag the file **install.sh** from that folder's **scripts** folder into the Terminal window, and press **Return**.

2. Wait about a minute. If your Mac asks whether **Terminal** may control **System Events**, click **OK**. That lets Nimantran start by itself when you log in.
3. At the end you see:
   ```
   Done. Nimantran version 1.6.0 is installed in /Users/<you>/nimantran
   Open it: click the Nimantran icon in the Dock, or go to http://localhost:3210
   ```

That's it. Nimantran now lives in a folder called **nimantran** in your home folder, and starts by itself every time you log in. You can close Terminal.

</details>

<details>
<summary><b>Step 5 – Open Nimantran</b></summary>

- Click the **Nimantran** icon in your **Dock**, or
- open your browser and go to **http://localhost:3210**.

Bookmark it (**Command + D**) so it's always one click away. This is what you'll see:

![Empty Nimantran page](docs/screenshots/1-empty-page.png)

</details>

<details>
<summary><b>Step 6 – Add your name and your email IDs (one time)</b></summary>

1. Click **Settings** (top right). Type your name in **Organiser name**, click **Save settings**.
2. Click the **Email IDs** tab. In the empty row at the bottom, type one of your email IDs and a name for it (for example "Me (Gmail)"), then click **Add**. Do this for each of your email IDs.

   ![Email IDs list](docs/screenshots/6-email-ids.png)

3. Click the **Groups** tab. In the **My IDs** box, type each of your own email IDs and press **Return**. Click **Save**.
   Your **My IDs** are ticked automatically every time you open Nimantran.
   You can also make groups for people you invite together (for example "My team").

   ![Groups](docs/screenshots/7-groups.png)

4. Click **Close ✕**.

</details>

<details>
<summary><b>Step 7 – Send yourself a test invite</b></summary>

1. Copy this and paste it into the big box on the left (**1. Paste the invite**):
   ```
   Test meeting
   24 December 2026
   3:00pm – 3:30pm
   Main Conference Room
   ```
2. On the right you see the title, date, time and venue filled in.
3. Under **3. Send to**, remove every email ID except one of yours (click its **×**).
4. Tick **Open in Mail to check before sending**. The button changes to **Open in Mail**. Click it.
5. **First time only:** your Mac asks **"Nimantran" wants access to control "Mail"**. Click **OK**.
6. Mail opens an email with the invite file (named after the meeting) attached. Click **Send** in Mail.
7. Open your mailbox. You get the invite with an **Accept** / **Yes** button. Accept it, and the meeting is in your calendar on 24 December at 3:00 pm.

Everything works. Delete the test meeting from your calendar.

</details>

---

## How to use it

<details open>
<summary><b>Send an invite (the everyday way)</b></summary>

1. **Copy** the meeting message from WhatsApp (long-press the message → **Copy**, or select the text on WhatsApp for Mac).
2. **Paste** it into the big box on the left. In a second, the right side fills in: title, date, start and end time, venue, online link, participants, and a description (Meeting ID, passcode and anything else).
3. **Check** the right side and fix anything that's wrong. A box you change turns orange and stays as you typed it.
4. Click **Send invite**.

![Details filled in from a pasted message](docs/screenshots/2-details-filled.png)

When it's sent, a big green **Invite sent** box appears with the meeting, who it went to and which account it came from. You can't miss it. Click **Start a new invite** (or press **Return**) to clear the page for the next one, or **Close** to stay. Until you change something, the button reads **Sent ✓** and the browser tab says **✓ Sent**.

![Invite sent confirmation](docs/screenshots/4-sent.png)

For the next invite, click **Start a new invite** in that box (or **Clear everything** on the left).

</details>

<details>
<summary><b>Choose who gets the invite</b></summary>

- **Your own IDs** (the **My IDs** group) are already there.
- **Add someone:** start typing a name or email ID in **Send to**. Suggestions appear, most-used first. Press **Return** to pick one.
- **New email ID:** type it fully and press **Return** (or a comma or a space).
- **A whole group:** click its green chip, for example **+ My team**.
- **Someone you often invite:** click their chip under **Frequent**.
- **Remove someone:** click **×** on their chip.

![Typing a name shows suggestions](docs/screenshots/3-send-to-suggestions.png)

**Send from:** pick the Mail account the invite should come from. Nimantran remembers your choice.

</details>

<details>
<summary><b>The invite came as a PDF or Word file</b></summary>

1. Save the files from WhatsApp (for example the invitation letter and the agenda).
2. Drag them onto the dashed box **Drop invitation or agenda files here**, or click **click to choose** and pick them all at once.
3. Nimantran reads them together. The date comes from the letter, the time from the agenda (first to last session), and the venue from the text.

![Invitation and agenda PDFs read together](docs/screenshots/8-pdf-invite.png)

Scanned PDFs (photos of paper) can't be read. Type the details on the right instead.

</details>

<details>
<summary><b>The message says "today" or "tomorrow"</b></summary>

"Tomorrow" depends on when the message was sent. If you paste an old message, set **Message received** (under the paste box) to the day it came: click **Yesterday**, or pick the date.

- If the message also has a written date (like "Date: 22/12/2026"), the written date is used, and a note tells you if the two don't match.
- If you copied the WhatsApp time stamp too (like `[21/12/26, 6:45 PM] Name:`), Nimantran sets the date for you.

![Message received date](docs/screenshots/9-message-received.png)

</details>

<details>
<summary><b>Sent the same invite before?</b></summary>

If you paste a message that was already sent, the box turns **light red** and tells you when and to whom it went. Clicking **Send invite** then asks **"Send it again?"** first. Extra spaces or capital letters don't fool it.

![Already sent warning](docs/screenshots/5-already-sent.png)

</details>

<details>
<summary><b>The meeting was moved to another time</b></summary>

Just paste the new message as usual. If you sent an invite with the **same title** in the last 30 days at a different date or time, an **orange note** tells you so. When you click **Send invite**, Nimantran asks:

- **Update that meeting**: the meeting moves to the new time in your calendar. No second copy. Pick this when the meeting was rescheduled.
- **Send as a new meeting**: both stay in the calendar. Pick this for a different meeting that happens to have the same name.

![Is this an update?](docs/screenshots/10-update.png)

Good to know:
- It works for invites sent with version 1.9.0 or later.
- Send the update to the same email IDs. Anyone you leave out keeps the old time.
- The email subject starts with **Updated:**.

</details>

<details>
<summary><b>Check the email in Mail before it goes</b></summary>

Tick **Open in Mail to check before sending**. The button becomes **Open in Mail**. Mail opens the finished email, and you press **Send** there yourself. Nimantran shows an orange **Opened in Mail — press Send there** box, so you know it hasn't gone yet. Untick it to send straight away. Nimantran remembers your choice.

</details>

<details>
<summary><b>What kind of messages it understands</b></summary>

| In the message | Examples it reads |
|---|---|
| Dates | `24 December 2026`, `Thursday, 24 December`, `24/12/2026`, `24.12.2026`, `today`, `tomorrow`, a weekday on its own like `Thursday` or `next Mon` (the next such day from when the message came) |
| Times | `5:00 – 6:00pm`, `10:30AM-11:30`, `3 pm`, `1500 hrs` |
| Online links | Microsoft Teams, Google Meet, Zoom, Webex, NIC VC |
| Venue | Lines with a room, floor, building or "Venue:" |
| Participants | A line of names, like `Ravi Kumar, Priya Nair, Meera Iyer` |
| Description | Meeting ID, passcode, and any other lines |
| One line | `Discussion on Example bid, Thursday 12 PM, CEO Office`: title, time and venue are picked out of the commas |

All times are India Standard Time (IST). With no end time (in the message or on the page), the meeting is set to 1 hour. If no date is found, everything else is still filled in and you just pick the date. Messages that say a meeting is **postponed** or **cancelled** are not sent; you get a note to update your calendar yourself.

</details>

---

## Help

<details>
<summary><b>Something isn't working</b></summary>

| Problem | What to do |
|---|---|
| The page doesn't open | Click the Nimantran icon in the Dock and wait 10 seconds. Still nothing? Run Setup Step 4 again. |
| "Send from" says **No accounts found** | Open the Mail app once and check your account is there (Setup Step 1). Then click **↻ Refresh**. |
| "Not allowed to control Mail" | Open **System Settings → Privacy & Security → Automation → Nimantran** and switch on **Mail**. Click **↻ Refresh**. |
| The date or time is wrong | Fix it on the right before sending. If the message said "tomorrow", check **Message received**. |
| A PDF is "not read" | It's a scanned image. Type the details on the right. |
| Gmail sends back "Message blocked … DKIM" | Update Nimantran to 1.8.0 or later. Invites now go out as the invite file only, with no email text, which Gmail accepts. |
| The invite arrives as a plain attachment | Some mailboxes show no Accept button. Open the attached **.ics** file to add it to your calendar. |
| `command not found: node` in Terminal | Node.js isn't installed. Do Setup Step 2, then close and reopen Terminal. |

</details>

<details>
<summary><b>Update to a newer version</b></summary>

1. Download the new version (Setup Step 3). Delete the old **nimantran-main** folder in Downloads first, so the new one keeps that name.
2. In Terminal, paste:
   ```
   bash ~/Downloads/nimantran-main/scripts/install.sh
   ```

Your saved email IDs, groups and sent history are kept. The version number shows at the top of the page.

</details>

<details>
<summary><b>Remove Nimantran</b></summary>

In Terminal, paste these two lines:

```
bash ~/nimantran/scripts/uninstall-autostart.sh
rm -rf ~/nimantran
```

This removes the app, the auto-start and all saved data.

</details>

<details>
<summary><b>Your data and privacy</b></summary>

- **On your Mac:** everything stays in `~/nimantran/data`:
  - `book.json`: your email IDs, groups and settings
  - `sent-log.txt`: a list of the invites you sent, used for the "already sent" and "is this an update?" checks (you can open it in TextEdit)
- **No AI or online service:** messages are read on your Mac with fixed rules.
- **Only Mail sends:** the only thing that leaves your Mac is the invite email, sent by Mail from your own account.
- **Only your Mac can open the page:** it answers this Mac only, not other computers on the network.

</details>

---

<details>
<summary><b>For developers</b></summary>

```
npm install
npm test                         # 43 checks: reading messages, PDFs, the page's API, sending (with a stand-in for Mail)
INVITE_NO_MAIL=1 npm start       # run without Mail, e.g. on Linux; open http://localhost:3210
```

| Path | What it does |
|---|---|
| `src/parser.js` | Reads a message: date, time, title, venue, link, participants, description |
| `src/bundler.js` | Groups pasted text and dropped files into meetings |
| `src/extract.js` | Gets the text out of PDF and Word files |
| `src/invite.js`, `src/ics.js` | Builds the invite email and its `.ics` file |
| `src/senders/mac-mail.js` | Lists Mail's accounts and sends through Mail (AppleScript) |
| `src/sentlog.js` | "Already sent" check and `sent-log.txt` |
| `src/store.js` | Email IDs, groups, settings (`data/book.json`) |
| `src/server.js`, `src/public/index.html` | The page and its API (answers only this Mac) |
| `scripts/install.sh` | Install or update into `~/nimantran` and start the app |
| `scripts/install-autostart.sh` | Builds `Nimantran.app` and adds it to Login Items |

All names, email IDs, links and places in `test/` and in the screenshots are made up.

</details>

---

**Licence:** MIT. Free to use, change and share. See [LICENSE](LICENSE).
