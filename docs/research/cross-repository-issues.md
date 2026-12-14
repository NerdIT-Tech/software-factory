# Can the factory file an issue in the Factory base's repository?

Research for [issue #80](https://github.com/NerdIT-Tech/software-factory/issues/80), part of the Retrospectives map ([#78](https://github.com/NerdIT-Tech/software-factory/issues/78)). Checked on 2026-12-14.

## Question

A factory job that runs in an adopting repository may want to open an Improvement Candidate in the Factory base's repository. Can it do that with the default `GITHUB_TOKEN`, or with a GitHub App installation token? What does each need, what must an organization set up, and what are the alternatives?

## Short answer

- **`GITHUB_TOKEN`: no.** Its permissions are limited to the repository that runs the workflow.
- **GitHub App installation token: yes**, if the App is installed on the Factory base's repository with Issues write, and the job can mint a token for the installation that owns that repository. In the same organization, this needs no new setup beyond the inputs `owner` and `repositories` on `actions/create-github-app-token`. An adopter in a different account needs the App installed on the base's account and that App's private key, which is a cross-account secret.
- **`repository_dispatch` needs the same cross-repository credential**, with Contents write instead of Issues write. It moves the issue's shape into the base, but it doesn't remove the credential.
- **A pull model** (a workflow in the base that collects Improvements from adopters) keeps every write credential in the base, at the cost of latency and read access to each adopter.

## Findings

### The default `GITHUB_TOKEN` can't write to another repository

- "The token's permissions are limited to the repository that contains your workflow." ([GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token))
- For access beyond that, GitHub points to a GitHub App installation token or a personal access token stored as a secret. ([Automatic token authentication](https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication))
- No `permissions:` block changes this: the block only narrows the token within its own repository.

### A GitHub App installation token can, within one installation

Permissions:

- Creating an issue (`POST /repos/{owner}/{repo}/issues`) needs the **Issues: write** repository permission. Adding a sub-issue and adding an issue dependency (`blocked_by`) also need Issues: write. All three accept installation access tokens. ([Permissions required for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps))
- The REST docs say that only a user with push access can set labels, assignees, a milestone, or the Issue type on a new issue, and that GitHub otherwise drops them silently. A parent issue needs triage access to both repositories. ([Create an issue](https://docs.github.com/en/rest/issues/issues#create-an-issue)) The docs don't say how this maps to an App token that has Issues write but no Contents write. See [Open questions](#open-questions).

Scope:

- A token "cannot be granted access to repositories that the installation was not granted access to." Without a repository list, a token gets every repository of the installation. A token lasts one hour. ([Generating an installation access token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app))
- `actions/create-github-app-token` scopes the token to the current repository when `owner` and `repositories` are empty. To reach another repository of the same owner, set `owner` and list it in `repositories`. Each `permission-<name>` input narrows the token; without one, the token inherits all the installation's permissions. ([create-github-app-token README](https://github.com/actions/create-github-app-token))
- One token belongs to one installation, and one installation belongs to one account. A token minted in an adopting repository can reach the base only if the same App is installed on the base's account.

Installation:

- An organization installs an App on **All repositories** or **Only select repositories**. An App whose visibility is "Only on this account" installs only on the account that created it. A public App installs on other accounts too. ([Installing your own GitHub App](https://docs.github.com/en/apps/using-github-apps/installing-your-own-github-app))

### How this repository uses an App token today

- `factory-implement.yml` and `factory-address-review.yml` mint a token in a publish job with `actions/create-github-app-token`, from `vars.FACTORY_APP_ID` and `secrets.FACTORY_APP_PRIVATE_KEY`. They set `permission-contents: write` and `permission-pull-requests: write` and pass no `owner` or `repositories`, so each token reaches only the current repository.
- The publish step gets the token as `APP_TOKEN`. `shared/manifest.ts` gives it only to jobs whose credential is `push`, and `cli.ts` hands it to the host as `pushToken`. No Agent step holds it (R-FACTORY-003).
- `cli.ts` builds one host per run, bound to `GITHUB_REPOSITORY`. Opening an issue in another repository needs a host that targets a second repository, with its own token.
- `factory-pr-review.yml` reads `vars.FACTORY_APP_SLUG` only to recognize the App's own pull requests.
- On 2026-12-14, the App that `FACTORY_APP_SLUG` names was installed on the owning organization with **All repositories** and Issues write (`gh api orgs/<org>/installations`). An adopting repository in the same organization can therefore mint a token for the base today: add `owner`, `repositories: <base repository>`, and `permission-issues: write` to the existing step. An adopter in another account can't.

### Alternatives

| Option | Credential in the adopting repository | What the base must set up | Trade-offs |
| --- | --- | --- | --- |
| **Push with an App token** | App private key; token scoped to the base and Issues write | App installed on the base with Issues write | Simplest. Works today in the same organization. The adopter holds a key that can mint a token for every repository of the installation, so the guard is the `repositories` and `permission-issues` inputs, not the key. The issue triggers the base's `issues` workflows, because only `GITHUB_TOKEN` events skip workflow runs. |
| **`repository_dispatch` to the base** | A token with **Contents: write** on the base | A workflow on the base's default branch that handles the event and opens the issue with its own `GITHUB_TOKEN` | Contents write is broader than Issues write. The base owns the issue's shape, deduplication, and labels. `event_type` is at most 100 characters, and `client_payload` holds at most 10 top-level properties and less than 64 KB. The issue that the base's `GITHUB_TOKEN` opens triggers no further workflows. ([Create a repository dispatch event](https://docs.github.com/en/rest/repos/repos#create-a-repository-dispatch-event), [Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)) |
| **`workflow_dispatch` on the base** | A token with **Actions: write** on the base | A dispatchable workflow with typed inputs | Same shape as `repository_dispatch`, with typed inputs, but needs Actions write, which can also cancel and rerun runs. |
| **Pull: a collecting workflow in the base** | None | A scheduled workflow in the base with an App token that reads each adopter, for example issues that carry an Improvement marker | No write credential leaves the base. Needs read access to every adopter and a way to find them, such as listing the installation's repositories. Latency equals the schedule. The base must avoid duplicates. |
| **File in the adopter, then transfer** | None beyond its own token | A person or job that transfers the issue | Transfer needs the same owner for both repositories, access to both, and no move from a private to a public repository. Labels and milestones carry over only if the target has a matching one. ([Transferring an issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/administering-issues/transferring-an-issue-to-another-repository)) The base is public, so a private adopter can't transfer to it. |
| **Fine-grained personal access token** | A person's token, as a secret | Org policy allows fine-grained tokens, optional owner approval | The issue shows as the person, not the factory. The token expires, by default within 366 days, and the org can block or require approval for it. ([PAT policy](https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization)) A poor fit for an automated, identity-neutral factory. |

## Open questions

- Can an App token with Issues write but no Contents write set the Issue type, labels, or a parent on a new issue? The REST docs talk about "push access" for users only. A one-off test against the base answers this. It matters because R-FACTORY-004 classifies an issue only by its Issue type, so an Improvement with a dropped type gets the default template.
- Should every Improvement go to the base? A Retrospective judges both the Factory base and the Repository config. An Improvement to the Repository config belongs in the adopting repository and needs no cross-repository credential.
- Do adopters in other accounts matter? If they do, push needs a public App or a shared key, and pull needs the App installed on each adopter.
- An adopter's issues and Retrospective content may be private. Writing them into the public base repository can leak them, so a cross-repository Improvement needs a rule about what it may quote.
- The base's `issues` workflows react to an issue that an App token opens. Decide whether an incoming Improvement Candidate should trigger them.
