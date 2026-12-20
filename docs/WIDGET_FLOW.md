# Jello widget flow

1. Open Profile, then Widget setup. The screen reads the saved mode and shows a preview of the eligible moment. In automatic mode, the newest completed moment is selected by completion time.
2. Select Set up Home Screen widget. The sheet explains how to add Jello from the iPhone Home Screen widget gallery in Small or Medium.
3. Return to Jello. WidgetKit reports installed Jello widget instances when the app becomes active. Check installation can also query again. An unsupported or failed query leaves installation status unknown.
4. Leave Show latest moment on for automatic selection, or choose a completed moment to pin it. Pending moments are excluded. If there is no eligible moment, the widget shows its empty state.
5. Jello copies both photos to its shared App Group and writes the WidgetKit snapshot before requesting a timeline reload. Installation and snapshot synchronization are separate outcomes. WidgetKit controls the actual refresh timing.
6. Opening the app, a notification received while the app is running, or refreshing Moments can trigger a sync. The refresh action on Widget setup also syncs the snapshot.
7. Snapshot updates and clearing are serialized. Signing out or deleting the account clears the snapshot and cached widget photos. The Home Screen widget itself can be removed from the iPhone Home Screen.

## Related app flows

- Sign in → finish profile → Camera, Moments, and Chat.
- Chat → Find friends → search by username or share an invite → accept the request or invite → chat or send photos.
- Camera → capture or select a photo → choose friends → send → recipients reply → completed Two Sides appears in Moments.
- Completed Moment → both participants approve public sharing → Discover. Either participant can withdraw approval.
- Profile → notification, widget, privacy, blocking, or account settings.

## Device verification

Install a build containing the WidgetKit extension and the installation-check bridge. Check the before-add and after-add states, both sizes, empty mode, automatic updates, fixed selection, app return, and sign-out cleanup on an iPhone.

## People widget (1–4 participants)

- Widget setup → People on your widget: pick up to four people (optionally yourself), reorder, remove, preview Small and Medium, then Save. The config is stored per user on the device (`jello.widget.people.v1.<userId>`). With no saved people the widget keeps the original single-moment behavior, so existing two-person widgets are unchanged; pinning a moment switches back to that mode.
- Each person has a fixed slot in the saved order. A slot shows that person's newest photo from any moment visible to the current user (side one = initiator, side two = responder). Slots update independently; an older or missing photo never replaces a cached one, so photos survive offline use and moment expiry.
- Photos are never cropped: the app writes a downscaled copy (≤900 px, aspect preserved) and a 36 px copy that the widget blurs behind the aspect-fit image. Files live in the App Group (`jello-slot-*`, `jello-avatar-*`) and are removed on sign-out.
- States: photo with relative time; friend who never posted → avatar/initials, name, "Waiting..."; you without a photo → camera icon, "Tap to capture" (opens the camera).
- Layouts: Small 1 / 2 side by side / 1 over 2 / 2×2; Medium 1–4 side by side; Large 1 / 2 stacked / 1 over 2 / 2×2. 3 pt gaps. Medium and Large link each slot; Small has one tap target.
- The app publishes 24 hourly timeline entries so "2h ago" stays current without extra reloads. New photos reach the widget when the app syncs (launch, foreground, notification while running, Moments refresh). WidgetKit decides when the Home Screen actually redraws.
- One configuration is shared by all widget instances: per-instance configuration would require an App Intent widget, which is iOS 17+ only.
