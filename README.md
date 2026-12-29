# Nimantran *Nimantran (निमंत्रण) means "invitation".*

**Convert meeting invites on WhatsApp to calendar invites on email.**

Meeting invites often come as WhatsApp messages or forwarded PDFs, not as calendar invites. So they never show up in your calendar, and you have to type every meeting in by hand or risk missing it. Nimantran fixes that: paste the message, and the meeting lands in your calendar.

**What it is:** a simple utility that runs in your browser. Paste a meeting invite, check the details it fills in, click **Send invite**, and the meeting shows up in your calendar. You can choose/set any email id to make this utility work

**New in version 1.9: rescheduled lists.** "Rescheduled from 28-12-2026 to 30-12-2026" now takes the **new** date (a plain "28 to 30 Dec" is still a range). Lists of sessions get full titles ("Presentation: M/s A – RFQ 9 – …") from the line above them, a "📍 Online / Venue" line below them becomes the place, a session "(subject to confirmation)" becomes a **tentative** invite, and invites already sent for the old date move to the new one instead of being sent twice.

**New in version 1.8: feedback.** On anything in **Needs your OK** that should never have been picked up, click **👎 Not an invite** (with a reason, if you like): messages much like it aren't asked about again. A new **Feedback** page lists what you marked (with undo), lets you paste a message that was **missed** to see how Nimantran reads it, and downloads everything as a text file to share, so each case can be fixed and tested. Also: an announcement with a date in one sentence and "call the helpdesk" in another is no longer taken for a meeting.

**New in version 1.7: postponed to a new time.** In a schedule update, a session "postponed to 30 Dec, 4 PM" (or "→ 4:00 PM") becomes a **tentative** invite at the new date and time. A session only "postponed", with no new date or time, changes nothing.

**New in version 1.6: tested against every way an invite could be missed.** About 40 kinds of invite message and reading problem, each tested end to end (see [What it catches](#what-it-catches-and-what-it-cant)). Photo captions, several meetings one per line, "12 noon", "at 4", Outlook and Google Calendar forwards, reminders, Teams links without a date, files not yet downloaded, messages that reach the Mac late, and a file that can't be opened no longer slip through. The sidebar warns if WhatsApp on the Mac is closed or has received nothing for a day.

**New in version 1.5: fewer misses.** Messages about several sessions at once ("❌ Postponed: … ✅ Will go ahead: …") are now read: sessions going ahead become invites, postponed ones already in your calendar wait for your OK. A message with meeting words and a time is never dropped silently. A message too new to read is looked at again as soon as it is 5 minutes old, not at the next scheduled time. Each check says how many messages it read.

**New in version 1.4: a cleaner look.** A sidebar on the left (automatic mode, its status, and everything you can open), and a workspace on the right. **Needs your OK** is an inbox: a list on the left, the chosen item on the right. **Activity** is grouped by day and shows how each item that waited for you ended ("→ Sent", "→ Ignored by you", or "Still waiting · Open").

**New in version 1.3: look back.** Read the last few days of your watched chats again (3, 5, 7, or any number up to 30). Handy after you add new chats, or after the Mac was off for a while. Everything it finds waits for your OK.

**New in version 1.2: replies.** When someone replies to an invite in WhatsApp ("Moved to 5 pm", "We will have this meeting later", "This stands cancelled"), Nimantran finds the meeting that reply is about and offers to update it, mark it postponed, or cancel it. It waits for your OK.

**New in version 1.1: automatic mode.** Choose the WhatsApp groups and contacts where invites come from, and Nimantran checks them a few times a day on its own. When an invite is clear, it sends the calendar invite for you. When it isn't sure, it waits for your OK.

**Also in version 1.1: Who's watched.** You build the watched list, and only that list is read. To help, Nimantran can suggest chats: pick a key person (your senior, say) and it shows the groups you share with them and everyone in those groups. You tick what to watch.

This is exactly as shown in GIF below: 

![Nimantran in 12 seconds: paste the message, check the details, click Send invite, and the meeting is in your calendar](docs/demo.gif)

---

## Features

- **Automatic mode (new in 1.1):** checks the WhatsApp chats you choose on a schedule you set, finds the invites among the ordinary messages, and sends, updates or cancels calendar invites on its own.
- **Your OK when it isn't sure:** a weekday without a date, a missing time, a possible cancellation… these wait in **Needs your OK**, with the original message, who sent it and when. Nothing there is sent without your click.
- **Only the chats you choose:** every other chat's messages are never read.
- **Who's watched (new in 1.1):** only chats you approve are watched. Nothing joins the list on its own, and you can remove any chat at any time.
- **Suggestions:** pick a key person and see the groups you share with them and everyone in those groups, marked ✓ watched, ✚ not watched yet or ⚠ no chat with you yet. Tick what to watch. The rest stay under **Suggested**, and new groups and members of that person show up there too.
- **Other ways to add:** search any chat by name, or pick people from a group's member list.
- **See exactly what is watched:** counts at the top, and searchable lists of watched groups, watched people (with how each was added), suggestions, people with no chat yet, and who suggestions come from.
- **Replies to an invite (new in 1.2):** a WhatsApp reply to an invite is matched to that meeting. A new date or time → **Send the update**; "later" or "postponed" with no new time → **Mark as postponed**; "cancelled" → **Cancel the invite**. Each one waits for your OK.
- **Postponed meetings stay visible:** the meeting keeps its old slot, titled **"POSTPONED: …"**, shown as free time and with no reminder. When a new time comes, the same invite moves and its title and reminder come back.
- **Look back (new in 1.3):** read the last 3, 5, 7 or up to 30 days of your watched chats again. Everything found waits in **Needs your OK**. Meetings already in your calendar, messages you already dealt with, and (unless you tick the box) meetings already over are left out.
- **Feedback (new in 1.8):** **👎 Not an invite** on any item in **Needs your OK** that should not have been picked up; similar messages are then not asked about again (a clear invite still goes out). **Report a missed invite** shows how Nimantran reads a pasted message and saves it. **Download feedback** gives a text file to share.
- **Activity:** everything it did, grouped by day, kept for 30 days. Each item that waited for you shows how it ended (sent, updated, postponed, cancelled or ignored by you), or **Still waiting · Open** if it is still in **Needs your OK**. Filter by **Sent & changed**, **Waited for you**, or **Skipped & other**.
- **Schedule updates (new in 1.5):** one message about several sessions, marked ❌ / "Postponed:" / "Cancelled:" and ✅ / "Will go ahead:". Each session going ahead becomes its own invite (date from the top of the message, time and venue from its line, notes such as "join through the Teams link shared by e-mail" in the description). A postponed session **with a new date or time** ("to 30 Dec, 4 PM", "→ 5:30 PM") becomes a **tentative** invite there (new in 1.7). A postponed session **with no new date or time** changes nothing, unless Nimantran sent it before: then it waits for **Mark as postponed**. A cancelled session that Nimantran sent waits for **Cancel the invite**. Everything else is noted in **Activity**.
- **Nothing meeting-like is dropped (new in 1.5):** a message that mentions a meeting, presentation, review, session … (singular or plural) and a time goes to **Needs your OK** if Nimantran isn't sure, instead of being ignored.
- **Tested against misses (new in 1.6):** see [What it catches](#what-it-catches-and-what-it-cant) for every kind of message and problem that is tested, and the few it can't read.
- **A warning if WhatsApp on the Mac isn't receiving (new in 1.6):** if the app is closed, or no message has reached the Mac for a day, the sidebar says so in red.
- **No waiting for the next scheduled time (new in 1.5):** a message under 5 minutes old is held back, and Nimantran looks again by itself as soon as it is old enough.
- **Short replies are left out:** "Yes mam", "Noted with thanks 🙏🏻", "Ok sir ji" and the like never become part of an invite.
- **Paste and go:** paste a meeting message, and the title, date, time, venue, online link, participants and description fill in on their own.
- **Reads the usual formats:** WhatsApp messages, copies of Google Calendar and Teams invites, one-line invites like `Review, Thursday 12 PM, CEO Office`, and numbered lists of several meetings.
- **PDF and Word files:** drop an invitation letter and an agenda together. The date comes from the letter, the time from the agenda.
- **Understands "tomorrow" and "Thursday":** counted from the day the message came, which you can set.
- **Check before sending:** every field can be corrected. With no end time, the meeting is set to 1 hour.
- **Sends a real calendar invite:** from your own email account through the Mail app, so it lands in your calendar with an Accept button.
- **Your email IDs ready to pick:** your own IDs pre-selected, groups, frequently used IDs, and suggestions as you type.
- **No accidental repeats:** warns you if the same invite was already sent.
- **Rescheduled meetings:** updates the meeting already in your calendar instead of adding a second one, and keeps the venue, link and other details the new message leaves out. For .gov calendars, the old invite is cancelled and a new one sent.
- **Cancelled meetings:** paste the cancellation message, or pick the meeting from **Sent invites**, and it is removed from calendars.
- **Clear confirmation:** a big "Invite sent" box tells you what went, to whom and from which account.
- **Starts with your Mac:** always at the same address in your browser, nothing to launch.

### What it catches, and what it can't

Every row below is a test that runs a made-up WhatsApp file through the whole of Nimantran. "Caught" means the invite is **sent**, or waits in **Needs your OK** when something is unclear. It is never dropped.

| Kind of message or situation | Caught |
|---|---|
| Plain invites: title, date, time, venue, online link | ✓ sent |
| Dates: 30.12.2026, 30/12/2026, 30th Dec, Dec 30, Wednesday 30 December, today, tomorrow, day after tomorrow | ✓ |
| Times: 4 pm, 16:00, 1100 hrs, 12 noon, 3:30 to 4:30 PM, 15:00-16:00 | ✓ |
| "at 4" (no am or pm), "Next Monday", a weekday without a date | ✓ waits: please check |
| Government circular wording ("A meeting will be held under the chairmanship of …") | ✓ sent |
| A visit, inauguration, address … (no word "meeting") with a date and a time | ✓ |
| Outlook "When:" and Google Calendar forwards; Teams invites (a Teams link with no date waits) | ✓ |
| WhatsApp formatting (*bold*, _italic_, ~struck-out~), emoji lines (📅 ⏰ 📍), a long agenda | ✓ |
| A photo with the details in its caption | ✓ |
| A PDF or Word invitation; one not yet downloaded waits and is read once it is | ✓ |
| An invite split over two messages; two invites a minute apart | ✓ |
| Several meetings in one message, one per line under "Tomorrow's meetings:" / "Schedule for …" | ✓ each one |
| "Rescheduled from 28-12 to 30-12" (a list or one meeting): the new date; already-sent invites move |  ✓ |
| A schedule update: "❌ Postponed: … ✅ Will go ahead: …" | ✓ (postponed to a new date or time: a tentative invite) |
| Replies: "moved to 5 pm", "we will have this meeting later", "this stands cancelled" | ✓ waits |
| "Reminder: … today at 4 pm" for a meeting you never got (one already in your calendar is not sent twice) | ✓ |
| A question about a meeting, "rescheduled to …" with no earlier invite, a meeting and a deadline together | ✓ waits |
| The same weekly message next week | ✓ sent again (a new date) |
| The same title on another day while the first is still to come | ✓ waits: moved, or a second meeting? |
| Posted by you in a watched chat | ✓ |
| A message that reaches the Mac late (the sender's phone was offline), or two in the same second | ✓ |
| A phone with its clock wrong | ✓ |
| A message under 5 minutes old | ✓ read a few minutes later, by itself |
| A file that can't be opened | ✓ waits; the other messages carry on |
| WhatsApp on the Mac closed, or nothing received for a day | ⚠ a red warning in the sidebar |
| An announcement with a date in one sentence and "call the helpdesk" in another (a meeting word and the date or time must be in the same sentence) | not an invite: ignored |
| A message you marked **👎 Not an invite**, and messages much like it | not asked again (until you click **Undo** in Feedback) |
| Chat, "Ok noted", "Yes mam 👍🏻", "Please share the file by EOD", "Meeting starts in 10 mins" | not invites: ignored |

**Not caught** (Nimantran can't read these):

- **A photo or scanned poster with no caption**: the text is in the picture. Copy the details into **Paste an invite**, or ask the sender for the text.
- **WhatsApp's own "Event" messages** (the calendar card some groups use): not readable from the Mac's chat file yet.
- **A message edited after Nimantran read it**: the first version counts. (A message edited within 5 minutes is read as edited.)
- **Messages in a chat not in Who's watched**, or that came before you added it: use **Look back…**.
- **Hindi or Hinglish** ("kal 4 baje meeting"): English only for now.
- **While WhatsApp on the Mac is closed or logged out**: nothing arrives. The sidebar warns you; once it is open again, messages come in and are read.

### Versions and roadmap

| Version | What | Where on GitHub |
|---|---|---|
| **1.0** | Paste an invite (or drop a PDF/Word file), check it, send it to calendars | branch `v1-manual-paste`, tag `v1.0.0` |
| **1.1 – 1.8** (now 1.8.1) | Watching WhatsApp on the Mac and sending, updating, postponing and cancelling invites on its own, with your OK when unsure | branch `whatsapp-monitoring` |
| **2.0** (next) | Monitoring WhatsApp done and baselined | tag `v2.0.0` |
| **After 2.0** | Senders (a PA sending invites for a team, say) use Nimantran so their invites land directly in people's calendars and WhatsApp | |

### Not done yet (WIP)

- **Telling you outside Nimantran when something needs your OK** (for example a Mac notification). For now, open the page and look at **Needs your OK**.
- **Reading WhatsApp from your phone.** Automatic mode reads WhatsApp's **Mac app**, which must be installed and signed in. (A bot on your WhatsApp account would be against WhatsApp's rules for personal accounts, so Nimantran doesn't do that.)
- Ideal way to build this is as agent inside your Whatsapp that saves you the pain of noticing the invite, copy pasting etc. The challenge is that WhatsApp does not allow agents/bots inside your Whatsapp and chances are high your Meta will ban your Whatsapp number. This is work in progress but would take time (I am trying a way that this does not requires Whatsapp business number. 
- **A Windows version.** Today Nimantran works on Mac only for now, because it sends through the Mac's Mail app.
- **Windows version** is work in progress.

---

## What you need

- **A Mac.** Nimantran is built for macOS for now.
- **The Mail app on your Mac, with your email account added** (this could be any email account with which you are comfortable sending calendar invites to yourself, for example Gmail or your office email). Nimantran sends each invite through Mail, from the account you choose.
- **Node.js** (free). Setup step 2 shows how to get it.
- **For automatic mode: WhatsApp's Mac app**, signed in with your number (free, from the App Store or whatsapp.com).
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
   Done. Nimantran version 1.13.0 is installed in /Users/<you>/nimantran
   Open it: click the Nimantran icon in the Dock, or go to http://localhost:3210
   ```

That's it. Nimantran now lives in a folder called **nimantran** in your home folder, and starts by itself every time you log in. You can close Terminal.

</details>

<details>
<summary><b>Step 5 – Open Nimantran</b></summary>

- Click the **Nimantran** icon in your **Dock**, or
- open your browser and go to **http://localhost:3210**.

Bookmark it (**Command + D**) so it's always one click away. This is what you'll see:

- **On the left, a dark sidebar:** the **Automatic mode** switch and its status, then **Needs your OK**, **Activity**, **Who's watched** and **Schedule**; under *Send it yourself*, **Paste an invite** and **Sent invites**; under *Set up*, **Email IDs & groups** and **Settings**.
- **On the right, the workspace** for whatever you picked, with **Check now** and **Look back…** at the top right.

![Nimantran when first opened](docs/screenshots/1-empty-page.png)

</details>

<details>
<summary><b>Step 6 – Add your name and your email IDs (one time)</b></summary>

1. Click **Settings** in the sidebar. Type your name in **Organiser name**, click **Save settings**.
   The second box, **Calendars that add an update as a second meeting**, is already set to `gov.in, nic.in`. Leave it as it is (see *The meeting was moved to another time*).

   ![Settings](docs/screenshots/13-settings.png)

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

1. Click **Paste an invite** in the sidebar. Copy this and paste it into the big box on the left (**1. Paste the invite**):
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

<details>
<summary><b>Step 8 – Turn on automatic mode (optional, version 1.1)</b></summary>

1. **Install WhatsApp on your Mac** (App Store, or whatsapp.com), open it and link it to your phone by scanning the QR code. Let it load your chats. Keep it signed in.
2. In WhatsApp on the Mac, open **Settings → Storage and data** (or **Chats**) and turn on **auto-download for Documents**, so invitation PDFs land on your Mac.
3. In Nimantran, click **Who's watched** in the sidebar. The first time, macOS may ask whether **Nimantran may access data from other apps**: click **Allow**. If it shows a message about **Full Disk Access** instead, open **System Settings → Privacy & Security → Full Disk Access**, switch on **Nimantran** (click **+** and pick it from your Applications folder if it isn't listed), then click **Try again**.
4. Build your watched list. The quickest way is **Suggest from a person**:
   1. **Pick the person**, for example your senior (search by name).
   2. **Groups you share with them:** tick the groups to watch. Every message in a watched group is read.
   3. **Everyone in those groups:** tick the people whose direct chats you want read. Click **Add … to the watched list**.

   Whatever you leave unticked stays under **Suggested**, where you can add it later or just leave it. Repeat for other key people. You can also **Search and add chats** by name, or **Add from a group's members**.

   ![Suggest from a person: their groups](docs/screenshots/14-suggest-groups.png)

   ![Suggest from a person: everyone in those groups](docs/screenshots/18-suggest-people.png)

5. **Switch on Automatic mode** at the top of the sidebar. Under the switch, **● ON** shows in green when it is on, and **● OFF** in red when it is off. Below it, one line each:

   | Line | Example |
   |---|---|
   | What is watched | Watching 22 groups and 138 people |
   | Next check | Next check: Sun 27-12-2026, 22:00 |
   | Last check | Last check: Sun 27-12-2026, 18:51 |
   | What the last check did | Result: 0 done, 0 need your OK |
   | How much it read | Read 12 new messages in 4 chats; 1 too new (under 5 min) |
   | When a message was too new | **Looking again at 10:52** for the newest message |

   During the trial, an orange note below says until when every invite waits for your OK.

   ![Automatic mode on](docs/screenshots/22-automatic-on.png)

   ![Automatic mode off](docs/screenshots/23-automatic-off.png)

   ![Looking again for a message that was too new](docs/screenshots/28-looking-again.png)

   If WhatsApp on the Mac is closed, or nothing has reached it for a day, a red line in the sidebar says so:

   ![WhatsApp warning](docs/screenshots/29-whatsapp-warning.png)

For the **first 3 days**, every invite it finds waits in **Needs your OK**, even the clear ones, so you can see how well it does. After that, clear invites go out on their own.

Automatic mode sends to your **My IDs** group, from the account last used in **Send from**. So send one invite yourself first (Step 7).

If WhatsApp's chat file can't be read, Nimantran says so and nothing else happens. Keep using **Paste an invite**.

</details>

---

## How to use it

<details open>
<summary><b>Automatic mode: what it does on its own, and what waits for you</b></summary>

At the times in **Schedule**, Nimantran reads the new messages in your watched chats. A message is only looked at once it is **at least 5 minutes old** (in case the sender deletes it). If a check finds a message newer than that, it holds it back and **looks again by itself** as soon as it is 5 minutes old (the sidebar says "Looking again at …"), so nothing waits for the next scheduled time. Each message ends up in one of these places:

| What the message is | What happens |
|---|---|
| A **clear invite**: a title, a written date (or "today" / "tomorrow") and a time | **Sent on its own** to My IDs. A change of time **updates** the meeting already sent; a clear "Cancelled" **cancels** it |
| An invite with **something unclear**: a weekday without a date ("Thursday"), no date, no time, a change mentioned mid-sentence, a possible cancellation | Waits in **Needs your OK** |
| A **reply to an invite** (WhatsApp's Reply, quoting the invite) that gives a new date or time, says postponed or "later", or says cancelled | Waits in **Needs your OK**, matched to that meeting (see below) |
| A message (not a reply) that clearly says a meeting is **postponed** | Waits in **Needs your OK**, with the meeting to pick |
| A **schedule update** about several sessions ("❌ Postponed: M/s A (11:00 AM), M/s B (12:15 PM) ✅ Will go ahead: M/s C, 3:00 PM – 4:00 PM, Conference Room") | Each session going ahead: an invite, **sent on its own** when the date and time are clear (or an update, if that session is already in your calendar at another time). Postponed **to a new date or time**: a **tentative** invite there, sent on its own (or the invite already sent for it moves there). Postponed with **no new date or time**: nothing, unless Nimantran sent it before (then it waits for **Mark as postponed**). Cancelled, and sent before: waits for **Cancel the invite**. The rest: noted in **Activity** |
| Anything else with **meeting words and a time** that isn't clear ("Can we meet tomorrow at 3 pm?", "Presentations today 3 pm, revised schedule to follow") | Waits in **Needs your OK**. Never dropped silently |
| **Not an invite**: chat, "Ok noted", questions with no meeting and time, deadlines ("submit by 5 pm"), reminders ("starts in 10 mins"), replies like "Will attend" | Ignored. Not stored anywhere |

The same invite forwarded twice, or a meeting already in your calendar, is not sent again.

**Needs your OK** works like an inbox. The number next to it in the sidebar says how many items wait.

- **On the left, the list**, newest first. Each item shows the meeting, the chat, who sent it and when, and chips that say what it is (**Not sure**, **Trial · ready**, **Look back**, **Reply · postponed**, **Cancellation** …) and the meeting's date.
- **On the right, the item you picked:** why it's waiting, the **original message**, and the details Nimantran read (you can correct them). Click **Send** or **Ignore** (for replies: **Send the update**, **Mark as postponed**, **Cancel the invite** or **Keep it as it is**). The next item opens by itself.
- When nothing waits, it says **You're all caught up**.

Nothing here is ever sent without your click.

![Needs your OK](docs/screenshots/15-needs-your-ok.png)

![All caught up](docs/screenshots/26-all-caught-up.png)

**Schedule updates.** For a message like this:

> Update on today's (28-12-2026) technical presentations for RFQ 4 – Example AI Services:
> ❌ Postponed: M/s Alpha (11:00 AM), M/s Beta (12:15 PM) and M/s Gamma (1:45 PM)
> ✅ Will go ahead: M/s Delta, 3:00 PM – 4:00 PM IST, 4th Floor Conference Room, Example Bhawan. You can also join online through the Teams link shared by e-mail.

Nimantran sends **"Technical presentation: M/s Delta – RFQ 4 – Example AI Services"**, 28-12-2026, 15:00–16:00, venue "4th Floor Conference Room, Example Bhawan", with the Teams note in the description. M/s Alpha, Beta and Gamma are postponed with no new date or time, so nothing is created for them. If Nimantran had sent one of them before (an invite on that day with that name in the title), that one waits for **Mark as postponed**. The rest are listed in **Activity** ("Postponed, not in your calendar so nothing to change: …").

If the message gives new times, each becomes a **tentative** invite (calendars show it as tentative; it keeps its reminder):

| The postponed line says | Tentative invite |
|---|---|
| M/s Alpha (11:00 AM) **to 30 Dec, 11 AM** | 30-12, 11:00–12:00 |
| M/s Beta (12:15 PM) **to 5:30 PM** | same day, 17:30–18:30 (the new time; the day stays) |
| **Postponed to 2 January:** M/s Alpha (11:00 AM), M/s Beta (12:15 PM) | each on 02-01 at its own time |
| M/s Alpha (11:00 AM **→ 4:00 PM – 5:00 PM**) | same day, 16:00–17:00 |
| M/s Gamma (1:45 PM) | nothing (no new date or time) |

If Nimantran sent that session before, the same invite moves to the new time (tentative) and keeps its venue and link, so you don't get two.

![A schedule update](docs/screenshots/27-schedule-update.png)

**Replies to an invite.** WhatsApp records which message a reply quotes, so Nimantran knows which meeting it is about: the invite it sent from that message, or one still waiting. (For invites you pasted yourself, it matches the quoted message by title and says so: check it is the right meeting.) The item shows the quoted message, the reply, and **Meeting this is about** (change it if needed). Then:

| The reply says | Buttons |
|---|---|
| A new date or time ("Moved to 5 pm", "Postponed to 30 December 4 pm", "Shifted to tomorrow 11 am") | The new date and times are filled in (the meeting keeps its length). **Send the update** moves the same invite. Or **Mark as postponed instead** |
| Postponed, no new time ("We will have this meeting later", "Postponed, new date will be intimated") | **Mark as postponed**, or **Cancel the invite** |
| Cancelled ("This stands cancelled", "Meeting will not be held") | **Cancel the invite**, or **Mark as postponed instead** |

**Keep it as it is** changes nothing. Updates go to the same email IDs as the invite. **Mark as postponed** keeps the meeting at its old time, titled **"POSTPONED: …"**, shown as free time and with no reminder, so you remember to chase the new date. A cancelled meeting is removed from calendars and stays in **Sent invites** as a record. If a reply comes to an invite that is itself still waiting, it shows on that invite under **Replies since**.

![A reply to an invite](docs/screenshots/21-replies.png)

**Look back.** Normally each check reads only the messages that came since the last check, starting from when you switched automatic mode on (or added a chat). To read past days again, click **Look back…** next to **Check now**:

1. Pick **3**, **5** or **7**, or type any number of days from 1 to 30.
2. Tick **Include meetings already over** if you want those too (left out by default).
3. Click **Look back now**.

Only the chats in **Who's watched** are read. What it finds:

| Found | What happens |
|---|---|
| An invite (clear or not), a reply, a cancellation | Waits in **Needs your OK**, marked "Found by looking back … days". **Nothing is sent on its own**, even after the trial |
| A meeting already in your calendar | Left out (counted) |
| A message you already sent, cancelled, postponed or ignored, or one already waiting | Left out (counted), so it never comes back |
| A meeting already over | Left out, unless you ticked **Include meetings already over** |
| Not an invite | Ignored, as always |

A line at the top says what it found ("Looked back 5 days: 2 now waiting for your OK, 1 already over (left out)"), the status shows "Last check: … (looked back 5 days)", and **Activity** keeps a record. Looking back doesn't change the normal checks: they carry on from where they were.

Good times to look back: after adding new chats to **Who's watched** (they are read only from when you added them), or after the Mac was off or asleep for a few days.

![Look back](docs/screenshots/24-look-back.png)

![What a look-back found](docs/screenshots/25-look-back-found.png)

**Feedback: when it picks up the wrong thing, or misses something.**

- **👎 Not an invite**: on any item in **Needs your OK** that should never have been picked up (an announcement, a chat, a task). Pick a reason if you like (*An announcement or circular*, *Chat or a reply*, *A deadline or task*, *Something else*), add a note, and keep **Don't ask about messages like this again** ticked. The item leaves Needs your OK and nothing is sent. Messages that share most of their words with it are not asked about again; Activity notes each one ("Not asked: much like a message you marked "not an invite" …"). A clear invite (title, date and time) is still sent, however alike.
- **Feedback** in the sidebar lists everything you marked. **Undo** makes Nimantran ask about messages like it again.
- **Report a missed invite**: paste a message that should have been picked up and click **Check how Nimantran reads it**. It shows whether it would be sent, wait, or be ignored, and what it reads (title, date, time, venue). **Save as a missed invite** keeps it.
- **⬇ Download feedback (.txt)**: everything above in one text file, to send to whoever maintains Nimantran, so each case is fixed and added as a test. It holds the message text, so check it before sharing.

![Not an invite](docs/screenshots/30-not-an-invite.png)

![Feedback](docs/screenshots/31-feedback.png)

**Activity** lists everything it sent, updated, postponed, cancelled, skipped or looked back on, grouped by day (**Today**, **Yesterday**, then dates) and kept for 30 days. Each item that waited for you ends with how it ended:

| Shown on the right | Meaning |
|---|---|
| **→ Sent · 23:00**, **→ Update sent**, **→ Marked postponed**, **→ Cancelled** | You clicked it, at that time. If you changed the title, it says "(sent as "…")" |
| **→ Ignored by you** | You clicked **Ignore** or **Keep it as it is** |
| **Still waiting · Open →** | It is still in **Needs your OK**: click to open it |

The buttons at the top filter the list: **All**, **Sent & changed**, **Waited for you**, **Skipped & other**.

![Activity](docs/screenshots/16-activity.png)



**Who's watched** shows what is read: the number of groups and people at the top, then searchable lists.

| List | What it shows |
|---|---|
| **Watched groups** | Every message in these is read, whoever sends it. **Members…** lets you add people from a group. Tick and **Remove** to stop watching |
| **Watched people** | Your direct chats with these people are read. Shows the watched groups they're in and how you added them. Tick and **Remove** to stop watching |
| **Suggested** | Groups and people suggested from the people in **Suggesting from**, with the reason. Tick and **Add**, or leave them. Anyone you removed may show up here again. Suggestions are never read |
| **No chat yet** | Watched people with no chat with you under the ID WhatsApp uses for them. If they message you, it is read. If you have an **older chat** with one of them (stored by phone number), pick it and click **Link** so that chat is read too |
| **Suggesting from** | The people suggestions come from. **See suggestions** opens their groups and people again; **Stop suggesting** removes them from this list (it doesn't change the watched list) |

When new groups or members turn up among the suggestions, **Activity** says so ("2 new suggestions to watch"). They are not watched until you add them.

If a person's chat with you is an **older one stored by phone number**, WhatsApp can't say which groups they're in. Nimantran then shows your groups and you tick theirs.

![Who's watched](docs/screenshots/19-whos-watched.png)

![Suggested](docs/screenshots/20-suggested.png)

**Schedule** sets the check times (India time). Set out of the box: Monday to Friday 08:00, every hour 10:00–16:00, then 18:00, 20:00 and 22:00; Saturday and Sunday 10:00, 14:00, 18:00 and 22:00. If the Mac is asleep at a check time, it checks once as soon as it wakes. **Check now** checks straight away.

![Schedule](docs/screenshots/17-schedule.png)

</details>

<details>
<summary><b>Send an invite yourself (paste and send)</b></summary>

Click **Paste an invite** in the sidebar.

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

Just paste the new message as usual. A message that starts with **Updated:**, **Rescheduled:** or **Postponed:** is fine: that word is left out of the title. (A message that says the meeting is **cancelled** is handled differently: see the next section.) If you sent an invite with the **same title** in the last 30 days at a different date or time, an **orange note** tells you so. When you click **Send invite**, Nimantran asks:

- **Update that meeting**: the meeting moves to the new time in your calendar. No second copy. Pick this when the meeting was rescheduled.
  - Whatever the new message says is used. Whatever it **leaves out** (venue, online link, participants, description, organiser) is **kept from the earlier invite**.
  - If the new message gives no end time, the meeting keeps its earlier length (for example 1 h 30 min) instead of 1 hour.
  - The confirmation says what was kept.
- **Send as a new meeting**: both stay in the calendar. Pick this for a different meeting that happens to have the same name.

![Is this an update?](docs/screenshots/10-update.png)

Good to know:
- It works for invites sent with version 1.9.0 or later.
- Send the update to the same email IDs. Anyone you leave out keeps the old time.
- The email subject starts with **Updated:**.
- **.gov addresses:** some office calendars (seen with .gov mail) add an update as a second meeting instead of moving the first. So when an update, or a resend of the same meeting, goes to an address ending in `gov.in` or `nic.in`, Nimantran first sends a **cancellation** of the old invite and then the **new invite**, to everyone. The old meeting disappears and only the new one stays. You get two emails instead of one. The list of such addresses is in **Settings → Calendars that add an update as a second meeting**. Clear it to always update in place.

</details>

<details>
<summary><b>The meeting was cancelled</b></summary>

There are two ways to take a meeting you sent off everyone's calendar:

- **Paste the cancellation message**, for example `Budget review stands cancelled` or `Cancelled: Budget review`. If it matches an invite you sent, an orange box shows that meeting with a **Cancel that meeting** button.

  ![Cancellation message](docs/screenshots/11-cancelled-message.png)

- **Pick it from the list:** click **Sent invites** in the sidebar. It lists the invites you sent that are still coming up. Click **Cancel meeting** next to one.

  ![Sent invites](docs/screenshots/12-sent-invites.png)

Either way Nimantran asks you to confirm. It then sends a cancellation to the same email IDs, from the account in **Send from**, and calendars remove the meeting. The email subject starts with **Cancelled:**.

Good to know:
- It works for invites sent with version 1.9.0 or later, from this Mac.
- Meetings someone else sent you can't be cancelled from here.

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
| Title | The first line that isn't a date, time, venue or list of names. `Updated:`, `Rescheduled:`, `1.`, `@`, `onwards` and the like are left out |
| Participants | A line of names, like `Ravi Kumar, Priya Nair, Meera Iyer`, or one name per line. A job title after a name goes in brackets: `Ravi Kumar (Vice President)` |
| Description | Meeting ID, passcode, and any other lines |
| One line | `Discussion on Example bid, Thursday 12 PM, CEO Office`: title, time and venue are picked out of the commas |
| A numbered list | `1. Budget review at 11 am` `2. PQ review @4 pm`: each item becomes its own meeting (a date line above the list counts for all). Pick which one to send from **Found N meetings** |
| Office as venue | `Review of PQ Platform O/o P&CEO`: "O/o …" at the end of the title goes to **Venue** |

All times are India Standard Time (IST). With no end time (in the message or on the page), the meeting is set to 1 hour. If no date is found, everything else is still filled in and you just pick the date.

A message that starts with **Updated:**, **Rescheduled:** or **Postponed:** is read as usual (the word is left out of the title), and sending it offers to update the earlier invite. A message that says a meeting is **cancelled** offers to cancel the invite you sent for it. A change written inside a sentence, like "the meeting is postponed to 2 January", is not turned into an invite: you get a note instead.

</details>

---

## Help

<details>
<summary><b>Something isn't working</b></summary>

| Problem | What to do |
|---|---|
| **Who's watched** says WhatsApp's Mac app was not found | Install WhatsApp from the App Store or whatsapp.com, open it, link it to your phone and let it load your chats. Click **Try again**. |
| **Who's watched** says macOS did not let Nimantran read WhatsApp's chat file | **System Settings → Privacy & Security → Full Disk Access** → switch on **Nimantran** (add it with **+** from your Applications folder). Click **Try again**. |
| **Who's watched** says the chat file is laid out differently | WhatsApp has changed something. Automatic mode can't run until Nimantran is updated; use **Paste an invite** meanwhile. |
| After an update, the new buttons or pages aren't there | Look at the version under "Nimantran" at the top of the sidebar. If it's the old one: your browser may have saved the new download as **nimantran-mac (1).zip** (or (2), (3)…), so `unzip nimantran-mac.zip` opened an older one. Unzip the newest file (Finder, Downloads, sort by date) and run the installer again. At the end it now says which version is running. Then reload the page with **Command + Shift + R** |
| Automatic mode found nothing, though an invite came | Is there a red ⚠ line in the sidebar about WhatsApp? Is the Mac awake and **WhatsApp on the Mac** up to date with your phone (open it and check the message is there)? Is that chat in **Who's watched** (search **Watched groups** or **Watched people**)? If the sender shows under **No chat yet**, link their older chat. Is the message from a group that is only under **Suggested**? Add it. Was the message under 5 minutes old? The sidebar then says **Looking again at …**: it is read then by itself. The sidebar line **Read … new messages in … chats** shows the last check did read your chats. To read a message again after an update of Nimantran, use **Look back… → 1 day**. |
| Someone you expected isn't watched | Search **Watched people** and **Suggested**. Or use **Suggest from a person** on someone in the same group and tick them |
| A PDF invite waits with "not downloaded" | Open that chat in WhatsApp on the Mac and click the PDF once to download it. Turn on auto-download for Documents (Setup Step 8). |
| The page doesn't open | Click the Nimantran icon in the Dock and wait 10 seconds. Still nothing? Run Setup Step 4 again. |
| "Send from" says **No accounts found** | Open the Mail app once and check your account is there (Setup Step 1). Then click **↻ Refresh**. |
| "Not allowed to control Mail" | Open **System Settings → Privacy & Security → Automation → Nimantran** and switch on **Mail**. Click **↻ Refresh**. |
| The date or time is wrong | Fix it on the right before sending. If the message said "tomorrow", check **Message received**. |
| A PDF is "not read" | It's a scanned image. Type the details on the right. |
| Gmail sends back "Message blocked … DKIM" | Update Nimantran to 1.12.1 or later. Older versions wrote the sender's name in a way Gmail rejects. |
| Your .gov mailbox shows **"Flagged by your organization rules … sent from an external organization"** | That's normal when the invite comes from a Gmail (outside) address. The invite is fine and is added to the calendar. To avoid the banner, pick your office account in **Send from**, if it's added to Mail. |
| After an update the page still shows the old version number | The old Nimantran is still running. In Terminal: `osascript -e 'quit app "Nimantran"'; pkill -f "nimantran/src/index.js"; sleep 2; open ~/Applications/Nimantran.app` and reload the page. |
| A rescheduled meeting shows twice in a calendar | Its address isn't in **Settings → Calendars that add an update as a second meeting**. Add its ending (for example `example.org`), save, and delete the extra meeting by hand once. |
| The invite arrives as a plain attachment | Some mailboxes show no Accept button. Open the attached **.ics** file to add it to your calendar. |
| `command not found: node` in Terminal | Node.js isn't installed. Do Setup Step 2, then close and reopen Terminal. |

</details>

<details>
<summary><b>Update to a newer version</b></summary>

1. Download the new version as a ZIP (Setup Step 3) into your **Downloads** folder. Leave it zipped.
2. In Terminal, paste:
   ```
   bash ~/nimantran/scripts/update.sh
   ```
   It takes the newest Nimantran ZIP in Downloads, installs it and restarts Nimantran.

Your saved email IDs, groups and sent history are kept. The version number shows at the top of the page: reload the page and check it.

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
  - `sent-log.txt`: a list of the invites you sent, updated and cancelled, used for the "already sent", "is this an update?" and **Sent invites** features (you can open it in TextEdit)
  - `sent-details.json`: the details of each invite as last sent, so an update can keep what the new message leaves out
  - `sources.json`: which WhatsApp message each invite came from (message IDs and invite IDs only), so a reply to it can be matched
  - `feedback.json`: what you marked "not an invite" and the missed invites you reported, with the message text (only on this Mac; never sent anywhere unless you download and share it)
  - `handled.json`: IDs of messages you already sent, cancelled, postponed or ignored (IDs and dates only, kept 60 days), so a look-back never brings them back
  - `watch.json`: your watched list, the people suggestions come from, and links you made (names and WhatsApp IDs only)
  - `watch-cache.json`: when each chat was added and the last suggestions, to notice new ones (IDs and counts only)
  - `auto.json`, `pending.json`, `activity.json`: automatic mode's settings, what waits for your OK, and the last 30 days of Activity
- **WhatsApp (automatic mode):** Nimantran reads WhatsApp's own chat file on your Mac, **read-only**, from a temporary copy that is **deleted straight after each check**. It only asks that file for messages from your **watched chats**. For a reply, it looks up the quoted message in the **same chat** only. To show names and suggestions, it also reads **chat names, group names and member lists** (names and IDs only, never messages). Messages that aren't invites are not stored. Nothing is ever written to WhatsApp, and nothing is sent to WhatsApp's servers.
- **No AI or online service:** messages are read on your Mac with fixed rules.
- **Only Mail sends:** the only thing that leaves your Mac is the invite email, sent by Mail from your own account.
- **Only your Mac can open the page:** it answers this Mac only, not other computers on the network.

</details>

---

<details>
<summary><b>Test cases: what Nimantran reads from real-looking messages</b></summary>

[`docs/test-cases.txt`](docs/test-cases.txt) lists every message the tests use (about 60, all made up) and exactly what Nimantran read from each: the message as pasted, then title, date, start, end, venue, online link, participants, description and notes. It covers WhatsApp messages, Google Calendar and Teams copies, one-line invites, numbered lists, PDFs with an agenda, reschedules and cancellations. For example:

```
Test case 41: One-line invite with commas and a bare weekday: Thursday, 1 hour, venue
Message received: 23-12-2026

Input:
Discussion on Example Platform bid , Thursday 12 PM, CEO Office

Output:
  Status       : ok
  Title        : Discussion on Example Platform bid
  Date         : Thu 24-12-2026
  Start        : 12:00
  End          : 13:00
  All-day      : no
  Venue        : CEO Office
  Online link  : (none)
  Participants : (none)
  Description  : (none)
  Notes        : "Thursday" taken as Thursday 24-12-2026, counted from 23-12-2026 (the day the message was received). If the message came on another day, change "Message received".
                 No end time given; set to 1 hour
```

The file is made from the tests, so it always matches the code. To make it again after a change: `npm run test-cases`.

</details>

---

<details>
<summary><b>For developers</b></summary>

```
npm install
npm test                         # 123 checks: reading messages, PDFs, the page's API, sending (stand-in for Mail), automatic mode, who's watched, replies, look back, and 40 ways an invite could be missed (test/misses.test.js, made-up WhatsApp file)
npm run test-cases               # writes docs/test-cases.txt: each test message and what Nimantran read from it
INVITE_NO_MAIL=1 npm start       # run without Mail, e.g. on Linux; open http://localhost:3210
```

| Path | What it does |
|---|---|
| `src/parser.js` | Reads a message: date, time, title, venue, link, participants, description |
| `src/bundler.js` | Groups pasted text and dropped files into meetings |
| `src/extract.js` | Gets the text out of PDF and Word files |
| `src/invite.js`, `src/ics.js` | Builds the invite, update or cancellation email and its `.ics` file |
| `src/senders/mac-mail.js` | Lists Mail's accounts and sends through Mail (AppleScript) |
| `src/sentlog.js` | `sent-log.txt` and `sent-details.json`: "already sent", "is this an update?", the Sent invites list |
| `src/merge.js` | Updates: keeps from the earlier invite what the new message leaves out |
| `src/actions.js` | Send, update and cancel: shared by the Send button and automatic mode |
| `src/meeting.js` | Turns a reading into the meeting fields shown and sent |
| `src/whatsapp.js` | Reads WhatsApp's Mac chat file (read-only copy): chat names, group members, new messages from watched chats, downloaded documents |
| `src/public/index.html` | The page: sidebar, inbox (`renderWaiting`), Activity grouped by day (`renderActivity`), Who's watched, Schedule, Paste an invite |
| `src/update.js` | `readUpdate`: one message about several sessions (❌ postponed / cancelled, ✅ going ahead); `readList`: several meetings one per line |
| `src/feedback.js` | Your feedback: "not an invite" (and similar messages), missed invites, the export |
| `test/misses.test.js` | Every way an invite could be missed, run end to end: add a case here whenever one slips through |
| `src/auto.js` (schedule updates) | `handleUpdate`, `findSession`; the safety net in `classify`; the follow-up check (`followUpDue`) |
| `src/auto.js` (activity) | `activityView()`: each waiting line with how it ended (`resolveNote` on your decision) |
| `src/auto.js` (look back) | `run({ lookback: { days, includePast } })`: past days again, everything waits; `handled.json` keeps what you dealt with |
| `src/auto.js` (replies) | `replyIntent` (new time / postponed / cancelled), `findTarget` (which invite a reply is about) |
| `src/watch.js` | Who's watched: the watched list you approve; suggestions (shared groups and their members); links; new suggestions |
| `src/auto.js` | Automatic mode: schedule, sure / unsure / ignore rules, trial, Needs your OK, Activity |
| `test/helpers/fake-whatsapp.js` | Builds a made-up WhatsApp chat file for the tests |
| `src/store.js` | Email IDs, groups, settings (`data/book.json`) |
| `src/server.js`, `src/public/index.html` | The page and its API (answers only this Mac) |
| `scripts/install.sh` | Install or update into `~/nimantran` and start the app |
| `scripts/install-autostart.sh` | Builds `Nimantran.app` and adds it to Login Items |
| `scripts/update.sh` | Installs the newest Nimantran ZIP from Downloads |
| `scripts/dump-test-cases.js` | Writes `docs/test-cases.txt` (`npm run test-cases`) |
| `scripts/link-test.sh` | Sends 4 test invites through Mail to check what a mailbox accepts |

All names, email IDs, links and places in `test/` and in the screenshots are made up.

</details>

---

**Licence:** MIT. Free to use, change and share. See [LICENSE](LICENSE).
