# GlucoDataHandler

**NOT A MEDICAL DEVICE.** This integration is a home convenience. Never use it
to decide on a treatment or a dose. Its values can be late, wrong or missing
(Wi-Fi, phone, Gladys restart…). The alarms of CamAPS FX, your pump or your
sensor remain the reference.

Unofficial integration, not affiliated with GlucoDataHandler, CamAPS FX or
any sensor maker.

[GlucoDataHandler](https://github.com/pachi81/GlucoDataHandler) is a free
Android app that collects glucose from many sources, including the
**CamAPS FX** notification. This integration brings that glucose into Gladys,
with no extra cloud account.

## What you get

A **Glycémie** (glucose) device with:

| Feature          | Value                                                |
| ---------------- | ---------------------------------------------------- |
| Glucose (mg/dL)  | the latest value, with history                       |
| Delta            | change in mg/dL over 5 minutes                       |
| Trend            | text with an arrow                                   |
| Trend (-3 to +3) | -3 falling fast, 0 flat, +3 rising fast              |
| Level (-2 to +2) | -2 very low, -1 low, 0 normal, +1 high, +2 very high |
| Data lost        | 1 when no value came for the chosen delay (15 min)   |

And a **"Glucose level changed"** scene trigger, filtered by level (very low,
low, normal, high, very high, data lost). It fires on a level change only, not
on every value. Scenes get `glucose`, `trend`, `level` and `previous_level` as
variables.

## Two ways to receive the glucose

Use one, the other, or both (duplicate values are ignored).

### Local mode (no Gladys Plus)

Gladys reads GlucoDataHandler every minute over the home Wi-Fi. Nothing goes
through the Internet. Away from home there is no value ("Data lost" switches
to 1 after the chosen delay).

In **GlucoDataHandler**: menu ⋮ → **Settings** → **Transfer values** → **Local web
server**, enable **Local web server**, enable **Open web server**
(so that other devices on the network can read it), and preferably set an **API secret**.
The server uses port 17580: enable it in one app only
(not in xDrip+ or Juggluco at the same time). In your router, give the phone a fixed IP address.

In **Gladys**, Integrations → GlucoDataHandler → Configuration: fill in the
**phone address** (e.g. `192.168.1.42`) and the **API secret**, save, then
click **Test the local connection**.

### Gladys Plus mode (anywhere)

GlucoDataHandler sends every new value to Gladys over the Internet, through
Gladys Plus.

1. In the Configuration screen, **Gladys Plus webhooks** block: paste your
   Gladys Plus Open API key and save.
2. Click **Show the Gladys Plus upload URL** and copy it. It ends with
   `?gdh=`: keep that ending, it is required.
3. In **GlucoDataHandler**: menu ⋮ → **Settings** → **Transfer values** →
   **Nightscout upload**. Enable the upload, paste the URL, leave the secret empty.

Keep this URL secret: anyone who knows it can send values to your Gladys.

## Add the device

Integrations → GlucoDataHandler → **Discovery**, then **Add** the Glycémie
device.

## Troubleshooting

- **Local test fails**: the phone must be on the same Wi-Fi as Gladys, with
  the "open to the network" option enabled and the same IP. Disable battery
  optimization for GlucoDataHandler.
- **Nothing through Gladys Plus**: check that the URL ends with `?gdh=` and
  that the Nightscout upload is enabled in GlucoDataHandler.
- **Units**: values and thresholds are always in mg/dL.
