# iTiger Router Controller versions

What changed in each version, newest first. The panel shows this same list under **Versions**. In Portuguese:
[CHANGELOG.md](CHANGELOG.md).

The 2.x line is iTiger's own and starts from mikrotik-manager 1.1.42. Versions 2.0.0 to 2.4.0 were numbered after they
were published; servers still showed them as 1.1.42. What came before is in [docs/release-notes.md](docs/release-notes.md).

## 2.34.4 - 2026-12-28

### Improvements
- **Guest registration**: first and last name in separate fields, and **WhatsApp/mobile** formatted as (00) 00000-0000 while typing. First name, last name, CPF and WhatsApp are required to buy, to use a voucher and for free access, and the page says which one is missing.
- **Registrations**: correcting a registration has the same fields. Existing registrations stay valid.

## 2.34.3 - 2026-12-28

### Improvements
- **Payments**: each sale shows whether the Pix, the code and the warning before the end were sent by WhatsApp and, when the Pix wasn't, why.
- **Pix by WhatsApp**: the message needs fewer router lookups, tapping the button again retries when it didn't go out, and the limit per number is now 5 an hour.

## 2.34.2 - 2026-12-28

### Improvements
- **Guest page**: redone top on the registration and payment screens. The logo and the name are no longer squeezed, even with a wide logo, and the chosen plan, with its price, has a card of its own.

## 2.34.1 - 2026-12-28

### Improvements
- **Pix details by WhatsApp**: the message now goes out when the guest taps the button that copies the code and unlocks the internet, once per purchase, and the page says so.

## 2.34.0 - 2026-12-28

### What's new
- **Pix details by WhatsApp**: when the charge is created, the guest gets the plan, the amount and how long it is valid, and in another message only the Pix code to copy. It only goes to who is connected to the hotspot, with a limit per number. On pages already open, tick the option in the guest page, review the texts and save.

### Improvements
- **Time to pay** explained better: the page and WhatsApp say that the access is temporary, that the internet is blocked again afterwards and that the voucher only comes after the payment.
- Whoever pays at the end of that time gets the same minutes once more, to receive the voucher by WhatsApp.

## 2.33.0 - 2026-12-27

### What's new
- **Warning before the end by WhatsApp**: whoever bought access gets a message about 15 minutes before it ends, once per purchase. In plans that count by use, both the time online and the deadline to use it count. On pages already open, tick the option in the guest page, review the texts and save.

### Improvements
- **Payment confirmed message**, shorter and more elegant, with the code, the plan and the support contact.

## 2.32.0 - 2026-12-27

### What's new
- **Payments** with a panel of its own: received, how many charges become a sale, the amount not paid and the time to pay, compared with the previous period. A chart of the charges paid and not paid, by day, week or month, and the state of them all. Tapping a state filters the list, which updates by itself.

### Improvements
- **WiFi finance**: the period, the router and the kind of sale stay chosen when switching between Summary, Revenue and Payments. Payments also takes dates of your choice.
- **Usage history**: the state of the accesses is on a card that filters the list too.
- **Plans**: each plan shows how much it sold in the last 30 days.

## 2.31.1 - 2026-12-27

### Improvements
- **WiFi finance** brings together, in tabs, the **Summary** with the numbers and charts, the **Revenue** as a table, the **Payments**, the **Plans**, the **Usage history** and the **Registrations**. Old addresses still open, and each person sees the same as before.
- **Guest Wi-Fi** keeps the **Users online** and the **Routers**.
- **Lists in pages**: the revenue history, the payments, the usage history, the registrations and the users online now come in pages of 20, 50 or 100 rows. The totals still add up the whole period.

## 2.31.0 - 2026-12-27

### What's new
- **WiFi finance**: a new page in the Wireless menu, with revenue, net amount, gateway fees, refunds, number of sales and average sale, compared with the previous period. Charts by day, week or month, by plan, by router and by time of day. Ready-made periods or your own dates, and a spreadsheet.
- **Fee and net amount of each sale**: the panel asks Mercado Pago for the fee of each Pix, past sales included.

### Improvements
- **Wireless menu**: also shown when there is only a router with a hotspot, with no radio of its own.
- **Payments**: the sale and the spreadsheet show the fee and the net amount, and refunds are checked for 180 days, not just 8.

## 2.30.1 - 2026-12-27

### Improvements
- **Plans on the guest page**: each plan shows in three lines: the name; the duration, speed and devices; and how the time counts.
- **Plans**: the list names the routers only when a plan isn't sold on all of them.
- **Plans**: an explanation, with an example, of the deadline to use a plan, and a warning when the deadline to use a plan equals its duration, because the guest then can't pause the time.

## 2.30.0 - 2026-12-27

### What's new
- **Usage history**, a new tab in **Guest Wi-Fi**: every access of every guest, with the time online, the data used and what is left, even while they are disconnected. The guest's registration shows the same, connection by connection.
- **How the time counts**, on each plan: **by use**, where time only passes while the guest is connected, with a deadline to use it, or **from activation**, as it was until now. Existing plans don't change by themselves.
- The rule shows beside the price, on the purchase page, in the WhatsApp message with the code and in the terms of use.

### Improvements
- **Keep how much data each access uses**, on the **Guest page**: the privacy notice then says so. On existing pages it starts off.
- The **Guest page** says when the system has new texts: check them, tick that they were reviewed and save. Until then, plans that count by use don't show to that page's guests.

## 2.29.3 - 2026-12-27

### Improvements
- **Support WhatsApp**: enter the number on the **Guest page**, and it shows with a link on the access page, on the purchase page and in the message with the code, in place of the e-mail.
- **Certificate of the guests' page**: when Let's Encrypt refuses, the panel says why and has a button to ask again right away.
- A plan called "1 hora" no longer says "1 hora" again beside its name.

## 2.29.2 - 2026-12-27

### Improvements
- **Internet to pay by Pix, with no limit of times**: each tap on the button gives the minutes again. If someone abuses it to browse without paying, set **Times a day** on the **Guest page**. The limit starts off, also on the pages that already exist.

### Fixes
- The internet to pay, and the one of the plan that was bought, are now opened by the server straight on the router. Before, they depended on the phone opening an address on the router, and the turn was spent even when it didn't.

## 2.29.1 - 2026-12-27

### Improvements
- **Paying by Pix on the guest Wi-Fi**: a single button copies the code and opens the internet. When the guest is back, the page shows until when the internet is open. When the time is over, the button is there again, up to 3 times a day.
- New pages give 3 minutes of internet to pay. On the ones that already exist, change **Minutes to pay** on the **Guest page**.

### Fixes
- The router didn't answer the way phones expect when they look for a login page, so it might not open by itself. Use **Update on the router** on the **Guest page** to fix the routers that already have the page.

## 2.29.0 - 2026-12-27

### What's new
- **Guest Wi-Fi payments**: a tab with every Pix sale, how much came in and how much was given back. Filter by period, status and router, search by the purchase number, and download a spreadsheet.
- **Purchases in the registration**: opening a guest also shows the plans they bought.
- **Refunds**: what you give back on Mercado Pago's site shows up here on its own within hours, or right away with **Check with the gateway**.

### Improvements
- A Mercado Pago test user's key saved as Production is now marked as Test, with a notice.

## 2.28.0 - 2026-12-27

### What's new
- **Code by WhatsApp**: once the Pix is confirmed, guests get the code on the phone they registered, from the same WhatsApp as the alerts. The internet is released right away, without waiting for the message, and the code stays on the purchase page. On pages that already exist, tick the option in the **Guests' page** and confirm the texts.
- **Ready-made plans**: while the list is empty, create four plans with one click and change what you like.

### Fixes
- The purchase page showed the Pix deadline in Brasília time. It now uses the time on the guest's phone.

## 2.27.0 - 2026-12-27

### What's new
- **Selling Wi-Fi by Pix with Mercado Pago**: guests choose a plan on the page, pay with a Pix code or QR Code and get in on their own, with the plan's time, speed and number of devices. The money goes straight to your account.
- **Internet to pay**: a button gives guests a few minutes online to open their bank app, limited per day.
- **One account per router**: in the guests' page, the fleet administrator turns sales on and chooses the receiving account. After updating, use **Update on the router** on routers that already have the page.

## 2.26.0 - 2026-12-27

### What's new
- **Guest Wi-Fi plans**: a tab to set the name, price, duration, speed, how many devices each purchase covers and which routers sell it. Turn plans on or off and change their order. Selling by Pix comes in a later version.

## 2.25.0 - 2026-12-27

### What's new
- **Payment Gateway in Settings**: store and test the key of Mercado Pago, PagBank (PagSeguro) or Asaas, for the test or the production environment. Each place can have its own account. Keys are encrypted and only administrators see the page. Selling by Pix comes in a later version.

## 2.24.0 - 2026-12-27

### What's new
- **Hotspot option in the device's registration**: it starts off, and Guest Wi-Fi only shows and only changes the devices that have it. Routers that already had vouchers, a guests' page or a hotspot made by the panel stay marked. If one is missing, edit the device and tick **Hotspot**.
- **Confirmation before configuring**: a window shows the router's name, IP, model and site and what will be done to it. The button is enabled only when you type the router's name.
- **Users online on every hotspot**: one tab shows who is connected now, on which router, for how long, when it ends and how much they used. Search by login, IP or device and filter by router.
- **Two ways to disconnect**: just take someone offline, and they can log in again, or end the login for good.
- **Routers with a hotspot in one place**: how each one is doing, how many guests it has and how close it is to its license's limit.
- **Guest Wi-Fi reorganized**: the tabs are now Users online, Routers and Registrations. Vouchers and the guests' page are inside each router.

## 2.23.0 - 2026-12-27

### What's new
- **Configure the whole router**: register a MikroTik with no configuration and the panel gets its hotspot ready: bridge-Hotspot with ether4 and ether5, guest network, DHCP, NAT, isolation and speed limit. There is a standard for the RB760iGS and one for the RB4011, and the page shows every step before applying.
- **The router can move**: the way it gets its internet isn't changed, and nothing depends on the port, address or network it is on. If something fails half-way, it goes back to how it was by itself.
- **Guests' page on the server's network**: when the router is on the server's own network, the panel creates the rules that open the page from inside, without hairpin NAT. Use **Update on the router** on routers that already have the page.

## 2.22.0 - 2026-12-27

### What's new
- **Guests' page**: Guest WiFi gets a page of its own, with 4 templates (2 light and 2 dark) and a logo, color and words you change while seeing the result. Guests get in with a voucher or with some free time per CPF, the Brazilian taxpayer number.
- **Registration before access**: name, CPF checked by its digits, and mobile. The address is optional and filled in from the postal code.
- **Privacy (LGPD, Brazil's data protection law)**: notice and terms kept by version, recorded acceptance, encrypted data, automatic deletion after the time you choose, and a My data page where guests ask to see, correct or delete what is theirs. The texts are drafts: have a lawyer review them.
- **Registrations in the panel**: search by CPF, correction, deletion, a file to hand to the guest, and requests with their 15-day deadline. Only administrators see them, and every look goes to the audit log.
- **Apart from the panel**: the page uses ports 18080 and 18443 and its own certificate, so it can face the internet without exposing the administration. It starts closed, and no router changes unless you say so. The steps are in docs/guest-portal.md.

## 2.21.0 - 2026-12-27

### What's new
- **Guests off your network**: Guest WiFi adds firewall rules so guests get the internet but can't reach your network or the router. Existing hotspots don't change by themselves: the page shows how each one stands and has an **Isolate guests** button.
- **Vouchers that end on the clock**: a voucher can now end some hours after the first login or on a date, which suits events. The system disconnects whoever is past the time. The old way, hours of use added up, is still there.
- **Several routers at once**: when creating the guest network, choose other devices to get the same setup. Those that already have a hotspot are left as they are.
- **Up to 500 vouchers per batch** (it was 100), and the page shows how many guests the router's license allows at once.

### Fixes
- Read-only accounts no longer see voucher codes, not even in the router's log.
- Printing shows each voucher's own limit and leaves out used and ended ones. "Print all" used to say "No time limit" on every card.
- Deleting a voucher asks for confirmation.
- Setup says so before it starts when the chosen interface doesn't exist or is part of a bridge.

## 2.20.1 - 2026-12-27

### Improvements
- **Supporting the project**: the text in the Pix window makes it clear that contributing is optional and changes nothing in the access to the system.

## 2.20.0 - 2026-12-27

### What's new
- **Support the project**: a heart in the top bar opens a window to contribute to iTiger by Pix, Brazil's instant payment system, with any amount. Scan the QR code with a bank app, or copy the Pix key or code.

## 2.19.0 - 2026-12-27

### What's new
- **SMS through Infobip**: under Settings, SMS, the administrator enters the address, key and sender of the Infobip account. There is a test message, a history with the delivery of each SMS and a daily limit against unexpected charges.
- **Recover the password by phone**: "I forgot my password", on the sign-in page, sends a code and lets the person create a new password. It works for those who confirmed a phone under My Password.
- **Second factor by phone**: each user can have a code by SMS or WhatsApp asked for after the password. The authenticator app is still available and is the safest option.
- **Server light on the sign-in page**: it shows whether the server is online and able to send codes. While offline, "I forgot my password" isn't shown. Signing in with a password or the authenticator app still works.
- **Backup codes**: turning on the second factor by phone gives 8 single-use codes, to sign in while the server is offline or without the phone.
- **Turn off a user's second factor**: under Users & Roles, for someone who lost the phone or the authenticator app.

## 2.18.0 - 2026-12-27

### What's new
- **Simple sum at sign-in**: the sign-in page asks for the result of a sum, such as 3 + 4, to confirm you are not a robot. The server checks it before looking at the password. A wrong answer only brings a new sum and doesn't count as a wrong password.

## 2.17.0 - 2026-12-27

### What's new
- **Sign-in protected against bots**: before each attempt, the browser solves a short calculation that the server checks. People using the panel don't notice it, and it gets heavier as wrong passwords repeat. It works on the local network, with no internet and no outside services.
- **Lock after wrong passwords**: after 5 mistakes for the same user, the address they came from waits 15 minutes. Other addresses can still sign in, so nobody can lock the administrator out.
- **Encrypted internal passwords**: the database passwords leave the `.env` file and are kept encrypted with the machine's own key. The system still starts by itself after a power cut. Updating with `install.sh` needs nothing else. Requires Ubuntu 24.04, Debian 12 or newer.

### Improvements
- Two-factor authentication keys are encrypted in the database.
- The audit log shows the user in sign-in attempts that failed.
- Error and sign-in responses reveal less about the system.
- Scripts that sign in with a username and password through the API must solve the same calculation. API tokens work as before.

## 2.16.2 - 2026-12-26

### Improvements
- **Update bell**: the yellow strip on the Dashboard gives way to a bell in the top bar, next to the theme icon, on every page. The number shows how many devices have a new RouterOS or RouterBOOT. A click opens the list with each one's current and new version.

## 2.16.1 - 2026-12-26

### Improvements
- **Server health**: the cards move to the first row of the Dashboard, above the summary of the devices.

## 2.16.0 - 2026-12-26

### What's new
- **Server health on the Dashboard**: CPU, memory, uptime, temperature and disk of the machine iTiger is installed on, at the top of the Dashboard, in cards like those of the PPPoE concentrator. It is read every 15 seconds, with nothing to install. Servers without a temperature sensor say so. Users limited to some sites do not see these cards.

## 2.15.0 - 2026-12-26

### What's new
- **CPU, memory and temperature charts**: the device's health over time, from 1 hour to 30 days, on the PPPoE concentrator page and on each device's Overview. The CPU chart shows the average and the peak. Readings the panel had already stored appear right away.
- **High temperature alert**: tells you when a device reaches 50 °C, on every device with a sensor. Change the threshold under Settings, Alerting.

### Improvements
- The high CPU alert now comes turned on, at 70% for 5 minutes in a row. If you had already turned it on or changed its threshold, your choice stays.

## 2.14.1 - 2026-12-26

### Improvements
- **User's first and last name**: two new fields when you add or edit a user, under Settings, Users & Roles. Both are optional, and the name appears in the list, below the username. Signing in still uses the username.

## 2.14.0 - 2026-12-25

### What's new
- **Health of the link's radios**: the link window shows CPU, memory, temperature, voltage and uptime of the AP and the Station, with a warning when CPU, memory or temperature is high. Only what each radio reports is shown; many models have no temperature or voltage sensor.

## 2.13.1 - 2026-12-25

### Improvements
- **Developer of this version**: in Settings, Organization, a cleaner card with the full name and a QR code. Point your phone's camera at it to save the contact.

## 2.13.0 - 2026-12-25

### What's new
- **Link nickname**: give each link a short name in its own window. The nickname becomes the title, shows in the list, the search and the alerts, and can be changed or deleted at any time. It stays in the panel: nothing changes on the radios.

### Improvements
- **New link window**: quality, signal and rate of both ends up front, with the two charts side by side, the same moment marked on both and the drops highlighted. While the window is open, the data refreshes by itself.
- Radios that don't report CCQ show the quality the radio reports, or the signal level, in its place.

### Fixes
- The SSID of a link was missing on radios with RouterOS 6.

## 2.12.0 - 2026-12-25

### What's new
- **PtP Links**: a new page under Monitoring with the point-to-point radios. The panel pairs the AP end and the Station end by itself and shows the state of the link, the signal and rate at each end, up to 30 days of history and the drops. It only reads the radios: nothing changes on them.
- Works with the wireless (RouterOS 6 and 7), wifi, wifiwave2 and 60 GHz packages. What is available depends on the radio's model and version.
- **Link alerts**: link down, link back up, signal below usual and rate below usual, over WhatsApp too. The signal is compared with what was usual for that link over the last week, not with a fixed limit. The rate alert is off by default, because the rate also falls with little traffic.
- Alerts can be turned off for a link, and a link can be removed from the list.

### Improvements
- Scheduled AP and spectral scans no longer use the radios of links or devices of the Wireless Systems type, because a scan drops the link for a few seconds. Manual scans are still there, with the warning.
- An account limited to some sites sees only its own end of a link between sites. The alerts of such a link go to those who receive every site.

### Fixes
- A radio in Station mode counted the AP at the other end as a connected client.

## 2.11.0 - 2026-12-25

### What's new
- **Recipients per site**: under Settings, WhatsApp, each recipient gets the alerts of every site, which is the default, or only of the ticked sites. That way each person can follow their own sites.
- **Users as recipients**: choose a registered user, with the WhatsApp on their account, or another contact or group. If the number changes on the account, the alerts follow. A user limited to some sites never gets alerts from the others.

### Improvements
- The Organization's coordinator and support technician are still told about offline devices at every site. If one of them is also an active recipient with the same number, what was chosen under Recipients applies.
- General system alerts, such as a failed panel backup, only go to those who get every site.
- Existing recipients keep getting alerts from every site.

## 2.10.0 - 2026-12-25

### What's new
- **User's WhatsApp and email**: under Settings, Users & Roles, enter the WhatsApp and email when you add or edit a user. Both are optional and appear in the list, in the new Contact column. An email can be on one user only. For now they are for reference: the system doesn't send alerts to them yet.

## 2.9.0 - 2026-12-25

### What's new
- **Sites per user**: when you add or edit a Viewer or an Operator, under Settings, Users & Roles, tick the sites it can access. It only sees and changes the devices, clients, events, maps and access of those sites. An Admin always has access to every site.
- For a new user, choose the sites or tick "All sites": the panel no longer lets you give access to everything by accident. Existing users stay as they were.

### Improvements
- The user list shows each user's role and sites. The globe icon still lets you give different roles in different sites.
- A user limited to some sites no longer sees the buttons to create, rename and delete sites, which the server already refused.

### Fixes
- Maintenance windows of other sites could be read through the API by a user limited to some sites.

## 2.8.2 - 2026-12-24

### Fixes
- On the Dashboard, the notice of unreachable devices and the count of critical alerts still showed in English to a panel in Portuguese. Other short counters in the panel were translated too.

## 2.8.1 - 2026-12-24

### Improvements
- **Panel translation completed**: firewall, VLANs, ports, bridges, radios, routing, certificates, firmware, Tunnels & PPP, topology and Settings now show in Portuguese, with table headers, buttons and dialogs. RouterOS terms such as bridge and firewall stay in English.
- Security, Config Health and Change Guard notices, and the server's most common errors, come in Portuguese too. Some rare notices may still show in English.
- Times such as "3 minutes ago" and the panel's dates follow the chosen language.

## 2.8.0 - 2026-12-24

### What's new
- **Portuguese and English**: pick the language by its flag in Settings, General. Each user has their own, kept in the account, and it switches right away. Whoever changes nothing stays in Portuguese. Some technical screens still show in English in Portuguese mode.
- **Company language**: the administrator sets the language of WhatsApp messages and of accounts that haven't chosen one yet. Message texts you edited stay as they are.

### Improvements
- Dates follow the panel's language, even when the browser is in another.

## 2.7.0 - 2026-12-24

### What's new
- **Router health in the PPPoE Concentrator**: CPU, memory, uptime, temperature and version at the top of the page, in the same cards as the device page. On models without a sensor, the temperature card says that the model doesn't report it.

### Improvements
- The concentrator's client list has pages of 20, 50 or 100 clients. Search, filters and sorting still cover all of them.
- The device temperature chart now works with RouterOS 6 too.

### Fixes
- Uptime showed in English on the device page.

## 2.6.0 - 2026-12-24

### What's new
- **PPPoE Concentrator**: a panel to follow the clients authenticated on the MikroTik itself over PPPoE, L2TP and other PPP services. It shows who is connected, for how long, and each client's address, speed and usage, with a connection history. It only reads the router and changes nothing on it.
- **Mass drop alert**: tells you when many clients of a concentrator disconnect within 10 minutes.
- **Watched clients**: mark a client with the star and get an alert when it drops and when it comes back.

## 2.5.0 - 2026-12-24

### What's new
- **Versions and what's new**: a page with the improvements in each version and their dates. When there is a new version, it shows what changes before you update, and the command to do it. A blue dot in the menu lets you know.
- **Check now**: looks for a new version right away, without waiting for the daily check.

### Improvements
- The system now has its own version numbers, starting at 2.0.0.

### Fixes
- When GitHub answers with an error, the system no longer concludes that it is already on the newest version.

## 2.4.0 - 2026-12-24

### What's new
- **Organization**: the details of the company using the system, for any country, with the address looked up from the CEP in Brazil. The system asks for them on first access.
- **Alerts to the coordinator and the support technician** on WhatsApp when a device goes offline or comes back.
- The developer's contacts, for support and customization.

## 2.3.0 - 2026-12-24

### What's new
- **GEO Panel**: every device on the map, with live status. One click shows how long a device has been down, its address and the on-site contact.

## 2.2.0 - 2026-12-24

### What's new
- **Place and contact**: address, coordinates, person in charge, WhatsApp and email of the place where each device is installed. Every field is optional.

### Improvements
- The license and credits are in the footer of the pages.

## 2.1.0 - 2026-12-24

### What's new
- **WhatsApp alerts**: messages to people and groups through your own Evolution API, with editable texts, history and automatic resending.
- **Channels per alert**: each alert goes out only through the channels you choose.

### Improvements
- Settings and alert names in Portuguese.

### Fixes
- The high CPU and memory alerts could be turned on but never fired. They now warn after 5 minutes in a row above the limit.

## 2.0.0 - 2026-12-24

### What's new
- **Remote access behind CGNAT**: the router opens a WireGuard tunnel to the server and needs no public IP. Winbox, WebFig, SSH and devices on the local network are opened with a time limit.
- **Interface in Portuguese** on the main screens.
- **Install and update with one command** on Debian and Ubuntu.
- iTiger Router Controller name and logo, with the source code open on GitHub.
