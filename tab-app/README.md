# Peira Lab for the tab

Read on your Samsung Galaxy tab. When something hits you, take a normal screenshot and keep reading.
The app sends it, encrypted, to your laptop over your own Wi-Fi and says, for example, "Kept, page 281".

It never records or watches the screen. It only looks at new files in the Screenshots folder.

## Get the app
1. Open the project on github.com and choose **Actions**, then **tab app**.
2. Open the newest run with a green tick.
3. At the bottom, under **Artifacts**, download **peira-tab-app**. It is a zip file.
4. Unzip it. Inside is `peira-lab-tab.apk`.

## Install it, the easy way (no cable)
1. Get `peira-lab-tab.apk` onto the tab (download it there, or copy it over).
2. On the tab, open **My Files** and tap the file.
3. The tab asks to allow installing from this app. Allow it, then tap **Install**.
   If Samsung's **Auto Blocker** stops it: Settings, Security and privacy, Auto Blocker, turn it off,
   install, then turn it on again.

## Install it by cable (from the laptop)
1. On the tab: Settings, About tablet, Software information, tap **Build number** seven times.
2. Settings, Developer options, turn on **USB debugging**.
3. Plug the tab into the laptop and tap **Allow** on the tab.
4. On the laptop: `adb install -r peira-lab-tab.apk`
5. Turn USB debugging off again.

## Pair it
1. Laptop and tab on the same Wi-Fi.
2. On the laptop, open Peira Lab and choose to pair a tab. A square code appears.
3. On the tab, open Peira Lab, tap **Scan the code** and point the camera at it.
4. Allow **all** photos (not "selected photos"), and notifications.
5. Tap **Open battery settings**, then Battery, **Unrestricted**. Also: Settings, Battery,
   Background usage limits, **Never sleeping apps**, add Peira Lab.
6. Tap **Check setup**. Every line should have a tick.

If the laptop has a firewall, it must let the tab in on port 4778.

## Using it
- Screenshot as usual. Only screenshots taken after pairing are ever looked at.
- Only reading apps are sent. The list comes from your laptop. To add one, tap a "Not sent" line.
- If a screenshot's file name does not say the app, it is not sent. Tap it to send it, or switch on
  **Send screenshots from every app**.
- Selected text: choose **Keep** in the menu over the selection (some apps put it under the three dots).
- Pictures and text can also be shared to **Keep in Peira Lab**.
- The **Peira** quick settings tile switches between Reading and Paused. Add it by editing the quick panel.
- Away from home, screenshots wait and are sent later.

## Updating
These builds are signed with a throwaway "debug" key, and each GitHub build makes a new one. Android
only updates an app signed with the same key, so installing a newer build usually fails with
"App not installed". Then uninstall Peira Lab, install the new one, and pair again. Nothing on the
laptop is lost. No signing key is stored in the repository or in GitHub.

## For developers
`gradle -p tab-app :core:test :app:assembleDebug :app:lintDebug` with JDK 17, Gradle 8.9 and Android SDK 35.
`core` is plain Kotlin with tests. `core/src/test/resources/vectors.json` holds the encryption test
vectors; the laptop engine should pass the same ones.

Fonts: GFS Didot and GFS Neohellenic by the Greek Font Society, under the SIL Open Font License 1.1
(see `FONTS-LICENSE.txt`).
