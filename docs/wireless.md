# Wireless

Outdoor PTP/PtMP bridges and CPE can use the **Wireless Systems** device category.
The [antenna aligner](antenna-aligner.md) is available only on Wireless Systems devices;
these radios also remain visible in the shared Wireless management pages.

Radios, SSIDs, RF health and guest access. Both the RouterOS 7 `wifi` package and the legacy
`wlan` package are supported; the platform detects which a device uses.

**Which devices count.** The wireless pages cover any device with radios of its own,
whatever type it was added as. All-in-one routers such as the hAP ac² (RBD52G) are
usually added as routers, and they get their **Radios** tab, a place on the wireless
pages, and live radio stats like any access point. CAPsMAN controllers are covered too, but a
controller with no radios of its own isn't counted as an access point
([CAPsMAN](capsman.md)). The manager checks whether a device has radios when it first sees it,
and checks a device with none again about once a day and on a manual **Sync**, so CAPsMAN switched
on later is found. A check that times out, or that the device cuts off, isn't recorded, and a device
that had a role only loses it when two checks in a row agree. It looks in both places: radios under the
legacy package's `/interface/wireless`, or under `/interface/wifi`, which every RouterOS 7.13+
device has because CAPsMAN is built in. A device counts only if one of those lists
interfaces. Many RouterOS 6 routers have the legacy package and no radios, and a hAP ac² on the
legacy package lists nothing under `/interface/wifi`.

## Radios and SSIDs

**Wireless → Radios & SSIDs** manages wireless interfaces and security profiles: create, edit,
enable, disable and remove SSIDs, with WPA2 and WPA3 profiles. An SSID can be deployed across
many access points in one action rather than configured per device.

Each new SSID is a virtual one on a radio: pick the radio for one access point. For several,
choose which radios (every radio, 2.4 GHz or 5 GHz) and MTM puts the SSID on each matching radio
of every AP, skipping radios CAPsMAN provisions and radios in station mode.

Band, frequency, channel width, power and country belong to the radio, not the SSID: every SSID
on a radio shares them. RouterOS lets you set them on a virtual SSID and ignores them there, so
MTM offers them only when you edit the radio itself (on Radios & SSIDs, or **Configure** on the
device's **Radios** tab). There each list holds only values that package accepts, and on the
wifi package only what that radio's hardware can do:

| Setting | wifi package (RouterOS 7) | legacy wireless |
|---|---|---|
| Band | `2ghz-g/n/ax/be`, `5ghz-a/an/ac/ax/be`, `6ghz-ax/be` | `2ghz-b/g/n`, `2ghz-onlyn`, `5ghz-a/n/ac`, ... (same band as the card) |
| Width | 20, up to 40 (or 40 above/below), up to 80, up to 160 MHz | the same, with the extension channels named (`20/40mhz-XX`), plus 10 and 5 MHz |
| Frequency | empty for the radio to choose, one, or a list (`5180,5200`) | empty for auto, or one |
| TX power mode | none (only a power limit) | default, card rates, all rates fixed, manual table |
| Installation | indoor, outdoor | indoor, outdoor, any |
| Country | `United States` | `united states` (MTM fixes the case for you) |

"Up to" widths let a device that can't do the full width connect at its own. Older devices that
struggle with anything wider than 20 MHz are best served with 20 MHz on that radio.

The form shows what the radio is *set* to. Where nothing is set (the wifi package's default is
the widest width and newest standard the radio has), it says so, with what the radio is
running at now. EAP authentication needs a RADIUS server, which this form has no place for, so
it's offered only on an SSID that already uses it.

A device's own **Radios** tab shows the same interfaces with live channel, connected client
count and signal distribution for that device alone.

Disabling a wireless interface, with the power button or by ticking **Disabled** when editing
it, asks first, naming the SSID: its clients will be disconnected, and if the device is managed
over that wireless link the manager may lose contact (#294). Enabling one doesn't ask.

## RF Health

**Wireless → Overview** aggregates the fleet:

- **Channel usage** across 2.4, 5 and 6 GHz, with co-channel overlap highlighted. Overlap is
  only counted between radios that can hear each other: each CAPsMAN controller's radios are
  one location, and each site's standalone APs are another. The dashboard's **co-channel
  overlap** warning uses the same analysis.
- **AP deployment density** — client count plotted against signal, so an AP serving many
  clients at poor signal is visible as a cluster in the wrong corner.
- **TX-retry histogram**, derived from per-client CCQ. Only a legacy `wireless` radio that
  isn't managed by CAPsMAN reports CCQ. `wifi` (Wi-Fi 6/7) radios don't, and a legacy radio
  under CAPsMAN doesn't either: its clients show only in the controller's
  `/caps-man registration-table`, which has no CCQ (#470). With no CCQ to read, the panel
  says so rather than showing an empty chart.
- **DHCP Pool Usage**: how full each address pool is (see
  [DHCP](network-services.md#dhcp)). It replaced the log-derived "WiFi Connectivity Success"
  funnel, which counted ordinary disconnects as failures (#156). An exhausted pool is the
  quiet failure worth watching: clients connect and get no address.

## Signal quality

Bands are **−70 / −55 / −45 dBm**:

| Band | Range |
|---|---|
| Poor | below −70 |
| Fair | −70 to −55 |
| Good | −55 to −45 |
| Excellent | above −45 |

An average phone drops off a network around −75 dBm and −85 is effectively the noise floor, so
the Poor band is genuinely poor rather than merely unimpressive.

Dedicated point-to-point radios — SXTsq, GrooveA and similar — run normally at around −80 dBm
and will read Poor here. One scale cannot serve both jobs; [Enlaces PtP](#point-to-point-links)
compares each link with its own usual signal.

## Point-to-point links

**Monitoring → Enlaces PtP** lists radio links: a radio in station mode and the access point it is connected to, read
from both ends once a minute. It uses the same read-only commands as the [antenna aligner](antenna-aligner.md)
(`print` and `monitor once`) on the `wireless`, `wifi`, `wifiwave2` and `w60g` menus.

- **Which radios are read**: devices of the **Wireless Systems** type, devices with a 60 GHz radio or a radio in station
  mode, and the access points of links already found. A `wifiwave2` radio (before RouterOS 7.13) is only found on a
  Wireless Systems device.
- **Which are links**: every connected station radio. On an access point, a station that is a managed device, any on
  60 GHz, and one that is alone on a Wireless Systems device or a radio in `bridge` mode. Phones and laptops aren't.
- A link is named by the station's MAC, so it keeps its history when the station moves to another access point.
- It is **down** when the end that answers no longer hears the other, and **no reading** when neither end has answered
  for three minutes. If the manager reaches one end only through the link, that end goes offline with it, so manage the
  near end too.
- **Usual** signal and rate are the medians of the last seven days, leaving out the last hour. A long link is weak by
  nature, so it is compared with itself rather than with a fixed limit.
- History is kept for `retention_ptp_days` (30; **Settings → General**). Links nobody has read for 90 days are removed.
- A link can have a **nickname**, set in its window (`PUT /api/ptp/:id/nickname`). It is kept in the panel only and replaces
  the radios' names in the title; alerts show both. It takes write access and access to both ends.
- The link's window shows the **health** of both radios (CPU, memory, temperature, voltage, uptime), from the regular device
  polls (`GET /api/ptp/:id/health`). A reading the model doesn't have is left out.
- A link between two sites shows each site-limited account its own end only.
- Scheduled AP and spectral scans skip the radios of links, stations and Wireless Systems devices.

Used on a real 5 GHz link with the `wireless` package on RouterOS 6; the other packages were tested with simulated radios.
Check the values against WinBox on your own models.

## Rogue and neighbour APs

Scan results are stored and cross-referenced against your own SSIDs and radio MACs. A foreign
BSSID broadcasting one of your SSIDs is flagged as an evil twin.

Scans run on demand or on a schedule; spectral scans are configured per radio.

With the newer **wifi** package a network's security shows its authentication types (for example
`wpa2-psk,wpa3-psk`). The older **wireless** package only says whether a network is encrypted,
so its networks show **secured** or **open**.

Some routers on the older package leave that flag out of the scan's API reply: a hAP ac² returns
address, channel, SSID, signal, noise and SNR, and nothing about privacy (#295), though the same
scan in the terminal has it. On those, MikroTik Manager runs the scan as a script, as the
terminal would, and reads the flag from its output; once a router is known to need this, later
scans go straight to the script. The first scan of such a router after the manager starts runs
twice, and a scan briefly takes the radio off its clients, as any scan on the older package does.

Where even that doesn't work (RouterOS 6, which can't return a script's output over the API, or
an API user without permission to run scripts), networks show **unknown**, with an explanation
on hover, rather than being guessed open or protected; betas before 0.73.0 showed them as open,
which was wrong.

The backend log notes, for every scan, which path it took and which fields came back, names
only (`[ap-scan] <device> <radio> (legacy wireless…): 179 rows, fields: …`), so a report like
this can be settled from one line.

A scan takes the radio off its channel: its clients drop for a few seconds, and so does the
radio's own link if it is itself connected to another access point (a wireless link, say). Avoid
scanning a radio the manager reaches the device through.

## CAPsMAN

Centrally provisioned access points are modelled separately — see [CAPsMAN](capsman.md).
**Set up CAPsMAN** makes a device a controller with one SSID; see
[Set up CAPsMAN](capsman.md#set-up-capsman).

## Guest WiFi

The page has four tabs. **Users online** lists everyone on every hotspot in view, each with the
router they are on, the time left and the data used. **Disconnect** offers two ways: off now but
free to log in again, or end the login for every phone that uses it. **Routers** shows each router
cleared for a hotspot, how it is doing and how close it is to its licence's limit, and is where one
is set up. **Registrations** is for administrators ([the guests' page](guest-portal.md)).

**Plans**, for fleet admins, holds what guests will be able to buy: name, price in reais, duration, speed, how many devices
one purchase covers, and which routers sell it. Guests see the plans in the order of the list, and one that is off isn't
offered. A change only counts for new purchases. Turn on
selling in each router's guests' page: see [Página do visitante](guest-portal.md#vender-por-pix).

The list is read from the routers when the page is open, at most every 10 seconds each, and isn't
stored. Read-only accounts see that a voucher is online, not its code.

Only devices with **Hotspot** ticked, when adding or editing the device, show here. It is off by
default, and the server refuses to read or change the hotspot of any other device. Unticking it
changes nothing on the router: its hotspot, vouchers and guests' page keep working. Before a router is
set up, a window shows which one it is and asks for its name to be typed.

**Wireless → Guest WiFi** builds a captive portal in one pass: a guest SSID on every radio,
VLAN segregation, an address pool, DHCP, a hotspot profile, a bandwidth-limited user profile
and optionally NAT.

On an access point whose radios a CAPsMAN controller provisions (including a legacy CAP), the
guest SSID isn't added to those radios, since the controller owns their SSIDs: the setup skips
them and says so, or stops if every radio is the controller's.

It also provides batch vouchers with printable sheets, a live guests-online table with the number
of guests the router's license allows, and a walled garden editor.

Setup can repeat itself on other routers, one at a time, with the same settings. A router that
already has a hotspot is left as it is, and one that fails doesn't stop the next.

### Keeping guests off your network

**Keep guests off your network**, on by default in setup, adds three firewall rules on the guest
interface, commented `itiger-guest:<hotspot>`. They only drop:

- new connections to private, carrier-shared and link-local addresses (the `itiger-guest-blocked`
  address list, which you can extend);
- connections to the router itself, except DNS, DHCP, time (NTP) and the hotspot's login page.

A hotspot made before 2.21.0, or outside the manager, isn't changed by an update. Its page says
whether it has these rules, and **Isolate guests** adds them. Both ways run under
[Change Guard](change-guard.md).

The rules cover IPv4 and private addresses. A local network with public addresses needs its own
entry in the list, and one with IPv6 needs its own IPv6 rules. Guests in the same Wi-Fi network are
kept apart by the access point's client isolation, not by these rules.

### Vouchers

A batch has up to 500 vouchers, and they end in one of three ways:

| Ends | Meaning |
|---|---|
| After the first login | The clock runs from the first login, online or not |
| By time online | Only time online counts (RouterOS's `limit-uptime`) |
| On a date (event) | All of them end at that moment, used or not |

RouterOS only counts time online, so the manager ends the first and the last kind: once a minute it
disables the vouchers past their time and disconnects whoever is using them. While it can't reach
the router, those guests stay online until it can, but never for more time online than the voucher
gives. **Print unused** leaves out vouchers that were used or have ended.

A voucher's code is its password, so read-only accounts and tokens don't see it, in the voucher list
or in the router's log.

Because it writes across several subsystems at once, review the summary step before applying.
