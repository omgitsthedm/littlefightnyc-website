# Little Fight NYC — Steam Assembly motion kit

Approved smooth tugboat animation. Six seconds, 25 fps. The complete tugboat holds for 1.4 seconds at the start and 2.0 seconds at the end; the first and final frames both match the static brand mark. Original three SVG paths are preserved. Exports were rendered from a 2048 × 2048 master, not enlarged from a small GIF.

Open `index.html` to preview shapes, compare both colorways, pause motion and download a specific file. `manifest.json` gives dimensions, byte sizes, duration and checksums. `validation.json` records the completed export checks.

## Colorways

Only two design colors in each asset:

- Orange #F97316 + black #000000.
- Orange #F97316 + white #FFFFFF.

**Google products use white on orange:** Gmail signatures, Google Chat emoji and Google profile imagery. The black-on-orange exports remain available for other approved placements.

Antialiased edges contain blends of that pair. This is intentional: forcing exactly two pixel values makes curved edges look jagged. MP4 uses video compression, so use PNG, GIF, APNG, WebP or SVG when exact pixel colors matter. No extra accent color, shadows, gradients or flash has been added.

A GIF cannot detect dark mode or switch its own colorway. Choose one version for an account. A website can select between versions using `prefers-color-scheme`; the gallery demonstrates this. Keep any email contact information as live text so the email client can adapt its appearance.

## Files and placements

| Family | Sizes | Formats and use |
| --- | --- | --- |
| Square | 32, 48, 64, 96, 128, 192, 256, 400, 512, 800, 1024, 1080, 2048 px | PNG stills. GIF at 64–1024 selected sizes; WebP at 256/512/1024; APNG 512; MP4 512/1080. Use square uploads for a service's native round avatar crop. |
| Circle / rounded square | 64, 128, 256, 512, 1024, 2048 px | PNG stills; transparent WebP 256/512 and APNG 512; scalable SVG stills. Rounded radius = one eighth of the side. |
| Email lockup | 480 × 128, 960 × 256 | GIF and PNG, plus 960 × 256 WebP. Display at 240 × 64 or 360 × 96; retain live contact text beside/below it. |
| Wide banner | 680 × 240, 1360 × 480 | GIF and PNG, plus 1360 × 480 WebP. The wordmark stays still while the tugboat moves. |
| Compact emoji | 128 × 128 | GIF sampled at 8⅓ fps, then optimized to 23 encoded frames. Approximately 18 KB; six-second timing retained. |
| Landscape / portrait | 1920 × 1080 / 1080 × 1920 | Silent MP4 and PNG poster. Prepared for video-capable placements; not a claim that a platform supports video avatars. |
| Vector stills | Scalable | Square, circle and rounded SVG in both colorways. |

The square 128 px GIF is the preferred email icon source, displayed at 64 × 64. The black version is 44,470 bytes. The 512 px square GIF is 220,087 bytes; the 1024 px version is 505,887 bytes. All sizes are listed in the manifest.

## Format choices

Use GIF for verified GIF animation placements. Its transparency is binary, so this kit leaves GIF avatar backgrounds full bleed and relies on native platform cropping. Use APNG or lossless animated WebP for smooth transparent circles and corners where supported. Use SVG/PNG for static fallbacks and MP4 for video fields. Browser support and upload-field support are different things. [MDN image format guide](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Image_types).

The gallery starts with stills when reduced motion is requested and includes pause/replay controls. Carry those controls into web integrations. Uploaded GIFs cannot enforce recipient accessibility or animation settings; the first frame is a complete readable mark.

## Platform research — checked October 26, 2026

These are support findings, not confirmations that an account has been configured.

- **Gmail signature:** use the white-on-orange compact GIF and live contact text. Google supports signature images and gives image sizing guidance. Keep displayed height at or below 100 px. Account/client behavior should be checked after insertion. [Signature guide](https://support.google.com/mail/answer/8395?hl=en), [image troubleshooting](https://support.google.com/mail/answer/11468381?hl=en).
- **Linktree profile image:** the current editor explicitly accepts uploaded animated GIFs. Use the 512 px square GIF with the native Classic circular crop. Video images and additional header layouts have separate paid-plan rules. [Profile image guide](https://linktr.ee/help/en/articles/9036585-add-or-change-your-linktree-profile-image).
- **Google Account / Gmail sender photo:** use the white-on-orange 512 px square GIF through Google Account → Personal info → Profile picture. In the October 26, 2026 account test, Google saved the GIF and served animated 64 px and 120 px versions with a six-second loop. This verifies the saved profile file, not playback in every recipient’s unopened inbox. Google says updates can take time across services. [Profile-photo guide](https://support.google.com/mail/answer/35529?hl=en).
- **Google Workspace Admin user photo:** its separate uploader requires JPEG/PNG, at most 5 MB. Those restrictions do not describe the Google Account photo picker. [Admin requirements](https://knowledge.workspace.google.com/admin/users/add-or-change-a-users-profile-photo).
- **Discord:** animated profile avatars and profile banners require Nitro. Banner files must be under 10 MB and at least 680 × 240. The kit provides both banner sizes. [Current profile guide](https://support.discord.com/hc/en-us/articles/4403147417623-Custom-Profiles).
- **Discord custom emoji:** under 256 KB; server permission and animated-emoji eligibility apply. Use the compact emoji export. [Custom emoji guide](https://support.discord.com/hc/en-us/articles/360036479811-How-to-Add-Custom-Emojis-on-Discord).
- **Slack custom emoji:** square images under 128 KB work best; GIFs can include at most 50 frames. The dedicated compact export satisfies both limits. Workspace permission is still required. Profile-photo animation is not established by Slack's photo-upload guide. [Emoji requirements](https://slack.com/help/articles/206870177-Add-custom-emoji-and-aliases-to-your-workspace), [profile photos](https://slack.com/help/articles/115005506003-Upload-a-profile-photo).
- **Telegram:** profile videos are supported; Premium makes them animate throughout the app, including chats and chat lists. Use an MP4, then verify the target client's uploader and playback. [Official explanation](https://telegram.org/blog/700-million-and-premium).
- **YouTube and X:** no animated profile GIFs. Use PNG for those fields. [YouTube branding](https://support.google.com/youtube/answer/10456525?hl=en), [X profile guidance](https://help.x.com/articles/166743).
- **GitHub:** its profile specification accepts GIF files under 1 MB and recommends roughly 500 px square, but does not promise animated avatar playback. The profile README is a separate image surface. [Profile reference](https://docs.github.com/en/account-and-profile/reference/profile-reference), [motion preferences](https://docs.github.com/en/account-and-profile/how-tos/account-settings/managing-accessibility-settings).
- **Google Chat:** use white on orange. Custom emoji are a Workspace feature and administrator-controlled. They are internal to the organization; they are not sender avatars or an external email branding mechanism. [Custom emoji guide](https://support.google.com/chat/answer/12800149?hl=en).

## Source

`editable-source/` contains the approved seekable HyperFrames composition. The export project was verified after updating HyperFrames from 0.8.204 to 0.8.205. Version 1.1 shifts the approved motion by 0.8 seconds to extend the opening hold; geometry, easing and total duration remain unchanged. The compact emoji export samples fewer frames. All 58 animated exports passed first/final-frame comparison against their static logo; see `endpoint-validation.json`. Preserve the complete-logo first frame, path geometry and clear space when producing another size.
