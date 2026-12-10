# Provenance and Clean-Room Policy

This policy explains where the behaviour in this codebase came from, and what
contributors and maintainers must not do. It exists so that the project stays
safe to use and safe to distribute.

It is short on purpose. If you cannot follow five rules, you cannot
contribute.

## The five rules

1. **Never put "Power BI", "Microsoft Power BI", or another vendor's product
   name in this project's own name, package names, domain, or branding.** Use
   such names in prose only, to describe what the project is comparable to, and
   only alongside the non-affiliation statement.
2. **Never describe this project as a clone, copy, replica, or unofficial
   version** of another product. "Alternative", "independent implementation",
   and "in the spirit of" are accurate. "Clone" claims a provenance the
   project cannot honestly assert.
3. **Never copy another vendor's source code, documentation prose, UI assets,
   icons, sample files, or brand assets into this repository.** Behaviour
   described in public documentation is fair to implement. The *text* of that
   documentation and the *pixels* of that interface are not.
4. **Never decompile, disassemble, or otherwise inspect a proprietary binary.**
   This project never looked at the internals of the product it is comparable
   to, and neither should a contributor.
5. **Never bundle an asset that is not openly licensed for redistribution** -
   including fonts and icons. This holds even when the asset is the obvious
   choice for the design.

## Provenance

Every implemented behaviour traces to exactly one of three sources:

- a **public standard** - an open specification, a published schema, a
  documented file format;
- **public documentation** - behaviour described in a vendor's or project's
  own public documentation;
- an **original design decision** - something this project invented.

When you propose a feature, say which of the three it comes from. If it comes
from public documentation, link it. The pull request should make the answer
obvious without asking.

The point is not paperwork. It is that a reader can tell, at any point, that
nothing here was copied from something they do not have the right to use.

## Why this matters for the people using the software

OpenDV's promise is that it is an independent implementation that the people
who built it own outright, and that it can be used, modified, and
redistributed without a licence complication for the person using it.

Every dependency in this project is MIT, Apache-2.0, BSD, or ISC licensed, and
the font is OFL. Nothing in the shipped product requires a source-offer
obligation or carries a copyleft obligation. Keeping it that way is a
deliberate property, not an accident, and this policy is how it stays that
way.

## The design system is not an exception

This project uses [shadcn/ui](https://ui.shadcn.com), whose components are MIT
licensed and copied into this repository, so the code is ours to read and
change.

That is the point of the choice. A component library that ships its own
typography defaults can quietly put a font in the build that is not licensed
for redistribution - which is how a project that means to be clean ends up
shipping something it does not have the right to ship. Copying the source
means every font, every token, and every default is visible in this
repository and answerable in review.

The type family is Inter, bundled under the SIL Open Font License, with
JetBrains Mono for code, also under the OFL. The build pipeline greps the
compiled CSS for `Segoe`, `Consolas`, and `Bahnschrift` and fails if any of
them appear, because a default slipping through is the realistic failure mode
here.

Segoe UI cannot be redistributed in a web application at all, and referencing
it locally would only work on Windows and would make the interface render
differently on different systems.

## File formats

This project uses its own plain-text project format. It does not read or
write another vendor's proprietary binary format.

Where a vendor publishes an open, documented format for interchange, using it
is fine and desirable. Where the internals of a binary format are not
documented, they are not to be reconstructed by inspection or by guesswork.

## Reporting a problem

If you believe something in this repository infringes a right, please report
it privately through GitHub's private vulnerability reporting on this
repository rather than opening a public issue. That gives maintainers a
chance to remove or replace the material before it is publicised.

## Related

- [CONTRIBUTING.md](CONTRIBUTING.md) - how to contribute.
- [TERMS.md](TERMS.md) - terms for users.
- [PRIVACY.md](PRIVACY.md) - what happens to your data.
