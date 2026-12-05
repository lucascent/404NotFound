# 404NotFound

> The loneliness that inevitably comes with growth seems to be the hardest thing to endure. How to escape loneliness or how to live with it becomes the first difficulty we face. The way out takes me back to the two books I referred to — to reading.
>
> Over a long stretch of loneliness, I spent my days feeling low and lost, empty inside, and could hardly take an interest in life. With nothing to occupy me, I opened a book. A page, then another, a book, then another, until my room could hold no more books. Little by little, the feeling of loneliness seemed to fade. Sometimes I would lose myself in a book, in a piece, in a paragraph. Across time and space, I felt an affinity with the author and found in them someone who understood me. In that free and exhilarating exchange of ideas, the loneliness suddenly vanished. Our hearts had met in the pages of a book.
>
> Reading is a way to take the initiative and try to work through loneliness.
>
> The company of books took me far from loneliness and marked the beginning of a livelier time. It is impossible to keep your attention on the same thing for long. Alongside what I read, all sorts of thoughts of my own would come to me. I jotted down scraps in a few words, brief questions and notes beneath a sentence, long passages or whole pieces of reflection. I also wrote rhyming pairs of parallel lines and modern poems of various lengths. Word by word, sentence by sentence, paragraph by paragraph, piece by piece, I had more and more writing of my own. In the spare moments of a busy life, I would take it out and talk with my past self, make friends with my past self, and feel less lonely still.
>
> If making friends this way with people I can neither see nor touch doesn’t count as getting away from loneliness, I think it at least counts as learning to enjoy solitude.
>
> Once I had words of my own, I had thoughts of my own as well. Besides writing down my thoughts for myself, I always wanted to share them. So I went on all sorts of platforms and forums, and there I found many readers of a like mind. We would discuss the writers and works we were all interested in, or debate the ideas of the different schools of philosophy we each supported, or get together to read and listen to what others had to say…
>
> Through reading, I made more and more friends online and in person. Sometimes we shared our views in words on a screen, sometimes we sent our thoughts by letter, and sometimes we exchanged points of view in voice calls.
>
> That time of feeling lost and lonely, so hard to endure, has receded farther and farther from me. I still feel lonely from time to time. Now, I suppose, the feeling simply suits the setting of my nightly walks alone and gives me a chance to steady my mood and ease the strain.
>
> Where do we begin to find our way out of loneliness? Reading may not suit everyone, but we have to begin with ourselves:
>
> “The first person you fall in love with in life should be yourself. Write poems for yourself, talk with yourself, find a place where you can grow quiet, and listen to your own heartbeat and breathing. I believe that when such a life steps out into the world, it will feel neither anxious nor lonely.”

404NotFound is a bilingual router management panel built on OpenWrt 25.12.6. Sign in to see which interfaces are online, arrange the overview around the readings you watch, or open a service to configure it. The same panel runs on x86/64 routers and generic ARM64 UEFI systems.

![English sign-in screen with the clock and frosted-glass form over the Prism wallpaper](previews/prism-login-en.png)

![English router overview with interface status, resource usage and traffic charts](previews/prism-overview-en.png)

[中文](README.zh.md)

## Using the panel

- Arrange the 13 default overview cards to follow interfaces, CPU, memory, network traffic and storage. The dashboard shows when a device or reading is unavailable.
- Configure interfaces, Wi-Fi, routes, DHCP, DNS and the firewall. Review changes before applying them. A management-address change has a 90-second confirmation window.
- Manage containers, SMB shares, VPNs, DNS resolvers and other services. Before starting services that use the same port or interface, the panel identifies the conflict and lets you decide how to proceed.
- Compare configuration history with the first-boot baseline and restore a file or a saved version.
- Choose English or Simplified Chinese on the sign-in screen or in the panel. Prism is the default wallpaper, alongside Blue Wave, Red Leaves, Ginkgo and Plain. The `+` swatch saves a personal image in the current browser. Glass cards stay light, and text drawn directly over a picture adjusts to the light behind each character.

## Try it locally

Install Node.js 22.12 or later and run these commands from the repository root.

```sh
npm --prefix panel ci
npm --prefix panel run dev
```

Open <http://localhost:5190> and sign in to the simulated router with `root` and `demo`. To build the production web interface, run `npm --prefix panel run build`. The output is in `panel/dist/`. [Panel development guide](panel/README.md)

## Build firmware

Use Linux with a case-sensitive filesystem. The build prepares OpenWrt 25.12.6 from a checksum-verified source archive, applies the project patches and overlays, and stages the web panel and device packages. Choose the profile for your hardware. [Firmware build instructions](docs/firmware.md)

| Target | Use | Build profile |
| --- | --- | --- |
| x86/64 Generic | 64-bit Intel or AMD routers and virtual machines | [x86-64.config](firmware/configs/x86-64.config) |
| ARM SystemReady armv8 Generic | Generic ARM64 UEFI systems, including Apple Silicon virtual machines | [armsr-armv8.config](firmware/configs/armsr-armv8.config) |

## Project layout

| Directory | Contents |
| --- | --- |
| [panel/](panel/) | React UI, RPC client, local router simulator and asset tools |
| [firmware/](firmware/) | Pinned source inputs, patches, device packages and target configurations |
| [scripts/](scripts/) | Source preparation, package selection checks and Parallels disk conversion |
| [design-assets/wallpapers/](design-assets/wallpapers/) | Full-resolution artwork, including Red Leaves and Ginkgo generated with [Sown](https://github.com/lucascent/Sown) |
| [previews/](previews/) | 4K sign-in and overview screenshots in both languages |

## License

The original panel, glass design and built-in wallpapers are distributed under Apache-2.0. OpenWrt and the bundled third-party software carry their respective licenses. [License overview](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
