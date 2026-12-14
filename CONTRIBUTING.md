# Contributing to the DOTC Pi Harness

Thanks for your interest to contribute to the DOTC Pi harness! This guide outlines the considerations and guidelines for making contributions.

## Contribution Criteria

The DOTC Pi harness provides shared tooling for problems demonstrated across products or teams. It is kept deliberately lean.

**New shared capabilities** and **substantial behaviour changes** must demonstrate a concrete problem, evidence that other teams experience it, and a sound reason the solution belongs in a shared harness rather than a team-owned extension. Prefer existing capabilities and configuration before adding new ones. If the need is currently limited to one team, keep the extension within that team and continue validating it locally. Not every useful extension needs to become part of the shared harness.

For team-owned extensions being proposed for promotion into the shared harness, the expected progression for a solution is as such:

1. Create prototype extension in your own product
2. Refine and test it sufficiently to attain representative usage, collect observed results, and tease out limitations and edge cases
3. Validate that the problem the package solves is also present in other products or teams
4. Put up proposal to promote package to the DOTC Pi harness

For small changes (e.g. bug fixes, routine maintenance), please open an MR directly.

## Put up a Proposal

Please discuss the problem with maintainers early before investing in a substantial implementation. There are different channels to do this:

- Internal Slack / F2F
- Create a new [issue](https://github.com/dotc-open/pi/issues) with the **Feature/Change Proposal** template and ping the maintainers for review

The contribution criteria are the same regardless of discussion channel.

## Guidelines

- Use the `init-pi-package` skill to initialise a package. Check that the new package is set up in the same way as the existing packages.
- If you used an agent to write the package, include the PRDs, RFCs, and plans in the respective folders.
- Test the package locally. Make sure it runs and does not clash with existing packages in the harness.
