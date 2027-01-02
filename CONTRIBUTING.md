# Contributing

hedon grows through the products that use it. Different products pull in different directions, and that is welcome: it is how a part finds the shape that suits more than one.

What belongs here: anything that keeps using a product free of annoyance and pleasant, whatever the framework. That includes how things feel: weight, softness, movement, sound. Such a part must respect the setting for reduced motion and never delay the action itself. Parts for text go to [agate](https://github.com/ChatteLapin/agate).

## Sending a change

Open a pull request from a fork. No issue is needed first, and a rough one is fine: say what was awkward in use, and what the change does. Open an issue only for something you will not build yourself.

- **Bring the case.** A test with the real situation (made-up data) says more than a long description.
- **When two products want different things**, both get heard. An option is the answer when both are right. When one behaviour is better for everyone, it becomes the default, also if that changes what is there.
- **Generic words only.** This repository is public. No product or company names, no internal URLs, IDs or data, in code, tests, commits and discussion alike.
- **No framework and no runtime dependencies.**
- Run `npm run type-check`, `npm test` and `npm run build`, and commit `dist/` with it. A part that touches the page gets a test in `test/browser/`, which CI runs in Chromium and WebKit.
- Add a line to `CHANGELOG.md` under "Unreleased". Leave the version alone.

## What happens next

A maintainer reads it, may push small fixes to the branch rather than send it back, and merges when CI passes. Conflicts in `dist/`, the changelog and the version are the maintainer's to sort out.

Releases gather what is on `main`. To use a change before one, install a commit:

```bash
npm install https://codeload.github.com/ChatteLapin/hedon/tar.gz/<commit>
```

Until 1.0 a breaking change raises the minor version, and the changelog says how to move.
