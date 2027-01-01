# What GitHub and Jira each record about Stages, approval, and links

Research for [issue 423](https://github.com/NerdIT-Tech/software-factory/issues/423), which belongs to [the composable factory map](https://github.com/NerdIT-Tech/software-factory/issues/421). It covers GitHub.com and Jira Cloud on January 1, 2027. It reports facts and what follows from them, and it leaves the design decisions to other tickets.

The claims come from the vendors' documentation and from their published API descriptions: GitHub's [OpenAPI description](https://github.com/github/rest-api-description) and [GraphQL schema](https://docs.github.com/public/fpt/schema.docs.graphql), and Jira's [OpenAPI description](https://developer.atlassian.com/cloud/jira/platform/swagger-v3.v3.json). Each **Facts** section holds documented facts. Each **Inferences** section holds conclusions that no page states. A few read-only calls to this repository are labeled "Live read". No call went to a Jira site, and no test issue was created.

Atlassian's support pages now say "space" for project and "work item" for issue. The API still says "project" and "issue", and so does this file.

## Summary

- **Stages:** Every Stage can be a Jira status. A move needs a transition between the two statuses, and Jira has no call that sets a status without one. A label, an issue property, or a custom field can separate two Stages that share a status. On GitHub, issue fields can hold a Stage, as labels can. GitHub's own issue statuses, in public preview, can't: the list is fixed, and GitHub changes them by itself.
- **Moves:** GitHub can't refuse a move from the wrong Stage, because it doesn't support conditional writes. Jira can, but only when the transition starts from that one status. A transition from any status, or from several, doesn't check it. Jira also rejects simultaneous transitions on one issue.
- **Approval:** Both report who made a change, when, and the account type. Neither can tell a person from an agent or a script that uses that person's credential.
- **Links:** Both have native sub-issues and Dependencies. Jira's resolution is configurable, can be empty, and isn't a visible field in a team-managed project. A Jira issue can hold a link to a GitHub pull request, and a second write with the same `globalId` updates it.
- **Hidden records:** Jira issue properties sit outside the body. GitHub has no hidden store, only visible ones outside the body. In both, anyone who can edit the issue can change the record through the API.
- **Credentials:** `GITHUB_TOKEN` with `issues: write` covers GitHub. Jira needs a separate secret. The narrowest documented one is a service account with access to one project and a token with `read:jira-work` and `write:jira-work`.

## Stages

### Jira facts

- A workflow can hold up to 200 statuses, and an admin can create new ones. [Data limits](https://support.atlassian.com/jira-cloud-administration/docs/data-limits-and-guardrails/), [add statuses](https://support.atlassian.com/jira-cloud-administration/docs/add-statuses-to-a-jira-workflow/)
- Each status belongs to one of three categories: To do, In progress, or Done. [Workflow status](https://support.atlassian.com/jira-cloud-administration/docs/what-is-a-workflow-status/)
- Renaming a status changes its name in every workflow and project that uses it. [Workflow status](https://support.atlassian.com/jira-cloud-administration/docs/what-is-a-workflow-status/)
- "For a work item to move between two statuses, a transition must exist. Transitions are also one-way." [Create transitions](https://support.atlassian.com/jira-cloud-administration/docs/create-workflow-transitions/)
- The edit call ignores a transition: "issue transition is not supported and is ignored here." Only the transition call changes the status. [Edit issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-put)
- The transition call takes a transition ID, not a target status. Get transitions lists the transitions that the account can perform from the current status, with the target status of each. [Get transitions](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-get), [transition issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-post)
- A workflow can allow a transition into a status from any status. [Create transitions](https://support.atlassian.com/jira-cloud-administration/docs/create-workflow-transitions/)
- Creating a status or a workflow through the API needs *Administer projects* for a team-managed project, or *Administer Jira* for a shared workflow. [Create workflows](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-workflows/)
- Reading the statuses of one project needs only *Browse projects*, and the result is grouped by issue type. [Get all statuses for project](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-projects/#api-rest-api-3-project-projectidorkey-statuses-get)
- The edit call can add and remove labels and set issue properties in one request. [Edit issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-put)
- A label can't contain a space. [Labels in Jira Cloud](https://support.atlassian.com/jira/kb/how-to-create-and-use-labels-in-jira-cloud/)
- JQL search can return stale data after a write, for a few seconds to minutes. `reconcileIssues` makes up to 50 named issues consistent. [Search and reconcile](https://developer.atlassian.com/cloud/jira/platform/search-and-reconcile/)

### Jira inferences

- The ten Stages in `shared/lifecycle.ts` fit in one workflow. `Recovering`, `Retrying`, and `Respeccing`, which GitHub stores as two labels each, could each be a status of their own.
- If no transition joins two statuses, the factory can't make that move. It would need a chain of transitions, each a separate write that can stop halfway, or a change to the workflow by an admin.
- If two Stages share a status, the status history can't show a move between them. The second value must record it.
- Different issue types can have different workflows. A Sub-task may therefore have other statuses than its Parent, and a mapping must hold for both.
- A mapping by status ID survives a rename. A mapping by name doesn't.
- The request schema of the transition call accepts `properties`, so the status and a second value might change in one request. The documentation has no example of it.

### GitHub facts

- **Labels.** Adding, replacing, and removing labels are separate calls. An issue update can replace the whole set of labels in one request. [Labels API](https://docs.github.com/en/rest/issues/labels), [update an issue](https://docs.github.com/en/rest/issues/issues#update-an-issue) Deleting a label from the repository removes it from every issue. [Managing labels](https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/managing-labels#deleting-a-label)
- **Issue fields.** An organization or a personal account can define up to 25 fields of four types: single-select, text, number, and date. A field applies across all of the owner's repositories. By default, only members and collaborators can see it. [Managing issue fields](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/managing-issue-fields-in-an-organization) Creating an organization field needs an organization administrator. [Create an issue field](https://docs.github.com/en/rest/orgs/issue-fields#create-issue-field-for-an-organization) Setting a value needs push access. [Issue field values](https://docs.github.com/en/rest/issues/issue-field-values)
- **Field history.** The timeline has events for a field that is added, changed, or removed. The added event carries the actor and the time. [Issues in GraphQL](https://docs.github.com/en/graphql/reference/issues)
- **Issue statuses.** They entered public preview on November 23, 2026. [Changelog](https://blog.github.com/changelog/2026-11-23-issue-statuses-and-repository-boards-are-in-public-preview/) The open ones are Backlog, Todo, In progress, and In review. The closed ones are Done, Not planned, and Duplicate. [About issue statuses](https://docs.github.com/en/issues/tracking-your-work-with-issues/learning-about-issues/about-issue-statuses#statuses-and-categories) The API also lists Draft. [Planning statuses](https://docs.github.com/en/rest/repos/planning-statuses)
- **Automatic changes.** GitHub changes the status when someone assigns the issue or links a pull request. For example, assigning a person moves Backlog to Todo. Project sync, when it's on, changes it too. "You can change the status of an issue, but you can't remove it." [Automatic status changes](https://docs.github.com/en/issues/tracking-your-work-with-issues/learning-about-issues/about-issue-statuses#automatic-status-changes)
- **Status history.** A `status_changed` webhook and Actions event carry the sender and the previous status. [Status webhooks](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/issue-status-webhooks-and-workflows) The GraphQL list of issue timeline items has no status event. [GraphQL schema](https://docs.github.com/public/fpt/schema.docs.graphql) Live read: issue 423 has the status Todo, and its REST timeline shows the assignment but no status change.

### GitHub inferences

- Issue statuses can't hold the factory's Stages alone. No page describes custom statuses, and there are fewer open statuses than Stages. GitHub also moves them without the factory, and the API can't report later who set one. They could be a display that follows the Stage.
- Issue statuses are already on in this repository. A factory job that only edits labels leaves the status as it was, so the two can disagree on screen.
- A single-select issue field can hold exactly one value, which fits a Stage better than a set of labels. The cost is a definition at the owner's level, outside the repository.

## Moves

### Facts

- GitHub: "Conditional requests for unsafe methods, such as `POST`, `PUT`, `PATCH`, and `DELETE` are not supported unless otherwise noted in the documentation for a specific endpoint." [Conditional requests](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests) The pages for labels, issue updates, and field values note no exception. The GraphQL inputs for issue updates, labels, and statuses have no field for an expected value. [GraphQL schema](https://docs.github.com/public/fpt/schema.docs.graphql)
- GitHub: removing a label "returns a `404 Not Found` status if the label does not exist." [Remove a label](https://docs.github.com/en/rest/issues/labels#remove-a-label-from-an-issue)
- Jira: the list of transitions is empty "if a request is made for a transition that does not exist or cannot be performed on the issue, given its status". [Get transitions](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-get) The transition call returns `400` for an invalid request and `409` for a conflicting update. [Transition issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-post)
- Jira: if several transitions are requested on one issue at the same time, "only one of those transitions will succeed". The others get an error, which Atlassian said would change from `400` to `409`. [Change notice](https://developer.atlassian.com/cloud/jira/platform/change-notice-update-in-simultaneous-transitions-issue-api/)
- Jira: a transition can start from any status, and the API marks it `isGlobal`. [Get transitions](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-get) In a team-managed project, one transition can also start from several chosen statuses. [Team-managed transitions](https://support.atlassian.com/jira-software-cloud/docs/create-edit-and-delete-transitions-in-team-managed-projects/)
- Jira: a transition can loop back to the same status. [Create transitions](https://support.atlassian.com/jira-cloud-administration/docs/create-workflow-transitions/)
- Jira: for an issue property, "There is no mechanism to handle concurrent edits". The last save wins. [Entity properties](https://developer.atlassian.com/cloud/jira/platform/jira-entity-properties/#limitations-of-entity-properties)

### Inferences

- On GitHub, a check of the expected Stage is always a read and then a write. Another run can move the issue between the two.
- Removing the expected Stage's label first might act as a claim, because the second run would get `404`. The documentation doesn't say that the removal is atomic.
- On Jira, a transition that starts from exactly one status names the expected Stage by itself. Jira should refuse it when the issue has left that status.
- That protection doesn't apply to a transition from any status, to one shared by several statuses, or to two Stages that share a status.
- Neither the `400` nor the `409` says that the issue left the Stage. An adapter must read the issue again to learn why Jira refused.

## Approval

### Who queued the issue, and when

| Question | GitHub | Jira |
| --- | --- | --- |
| Who added the queue value | `LabeledEvent.actor`, or the actor of an issue field event | `author` of the changelog entry for the status or the label |
| When | `createdAt` on the same event | `created` on the same entry |
| Source | [Issues in GraphQL](https://docs.github.com/en/graphql/reference/issues), [timeline API](https://docs.github.com/en/rest/issues/timeline) | [Get changelogs](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-changelog-get) |

- A Jira changelog entry lists each changed field, with the old and new values. The bulk changelog call can filter by up to 10 field IDs. [Bulk fetch changelogs](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-changelog-bulkfetch-post)
- A Jira transition request can carry `historyMetadata` with an `actor` that the caller writes. [Transition issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-post) It isn't evidence of who acted. Only `author` is.

### When the title and body last changed

- **GitHub body:** `lastEditedAt` and `editor` describe the last edit, and `userContentEdits` lists edits. [Issues in GraphQL](https://docs.github.com/en/graphql/reference/issues) GitHub keeps at most 100 edits for each item and drops the oldest ones between the original and the newest 99. Deleting a revision removes its content but keeps its author and time. [Edit history](https://docs.github.com/en/communities/moderating-comments-and-conversations/tracking-changes-in-a-comment)
- **GitHub title:** a title change goes to the timeline as a rename event with an actor and a time. [Editing an issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/editing-an-issue), [issues in GraphQL](https://docs.github.com/en/graphql/reference/issues)
- **Jira:** the changelog is "a log of changes made to issue fields", sorted by date. [Get changelogs](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-changelog-get) Inference: the title is the `summary` field and the body is the `description` field, so both appear there. No page lists the fields that the changelog covers.

### Whether an account is a person

- **GitHub:** the GraphQL types that implement `Actor` include `User`, `Bot`, `Organization`, `Mannequin`, and `EnterpriseUserAccount`. [Users in GraphQL](https://docs.github.com/en/graphql/reference/users) The REST label event also has `performed_via_github_app`. [Timeline API](https://docs.github.com/en/rest/issues/timeline)
- **GitHub:** an app's requests on behalf of a user "will be attributed to that user". [Acting for a user](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/identifying-and-authorizing-users-for-github-apps)
- **Jira:** `accountType` is `atlassian` for a regular account, `app` for a system account, or `customer` for a service desk customer. `appType` then separates a service account (`service`) from a Rovo agent (`agent`). [Get user](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-users/#api-rest-api-3-user-get) In the OpenAPI description, a changelog author has `accountType` but not `appType`.
- **Jira:** an automation rule acts as "Automation for Jira" by default. A project admin can set the rule to act as themselves, and an app admin can set anyone. [Flow actor](https://support.atlassian.com/cloud-automation/docs/what-is-a-rule-actor/)
- **Jira:** a workflow trigger from a development tool moves the issue as the matching Jira user, or as an anonymous user when none matches. [Workflow triggers](https://support.atlassian.com/jira-cloud-administration/docs/understand-workflow-triggers/)

### Inferences

- Both Trackers can show that an account is a system account. Neither can show that a person was at the keyboard. A personal access token, a Jira API token, or an automation rule that acts as a person all look like that person.
- On GitHub, `performed_via_github_app` can expose an app that acted for a user. It can't expose a personal access token.
- A Jira changelog entry may have no usable author after an anonymous transition. The approval rule needs an answer for that case.
- If a Jira Stage lives in an issue property, no documented record shows who set it. A Stage that approval depends on needs a status, a label, or a field.

## Links

### Sub-issues

- **GitHub:** a parent can have up to 100 sub-issues and eight levels. [Adding sub-issues](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues) Earlier research covers the [relationship APIs](https://github.com/NerdIT-Tech/software-factory/blob/research/github-relationship-apis/docs/research/github-relationship-apis.md).
- **Jira:** a Sub-task needs a subtask issue type and a `parent`, and it must be in its parent's project. [Create issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-post)
- **Jira:** an admin can turn Sub-tasks off and can create several subtask types with different names. [Configure sub-tasks](https://support.atlassian.com/jira-cloud-administration/docs/configure-sub-tasks/) The API marks each one with `subtask: true`.
- **Jira:** in a team-managed project, "Unlike in company-managed spaces, subtasks can't be nested directly beneath work items at the Epic level." [Team-managed subtasks](https://support.atlassian.com/jira-software-cloud/docs/manage-subtasks-in-team-managed-projects/)
- **Jira:** the default levels are Epic (1), Story (0), and Subtask (-1). [Work type hierarchy](https://support.atlassian.com/jira-cloud-administration/docs/configure-the-issue-type-hierarchy/)

### Dependencies

- **GitHub:** the "blocked by" link is native and has read and write calls. [Issue dependencies API](https://docs.github.com/en/rest/issues/issue-dependencies)
- **Jira:** the default link types include "blocks" and "is blocked by". An admin can rename or delete a link type, and can turn linking off for the whole site. [Link work items](https://support.atlassian.com/jira-software-cloud/docs/link-issues/), [configure linking](https://support.atlassian.com/jira-cloud-administration/docs/configure-issue-linking/)
- **Jira:** creating a link that exists already reports success, so the call is safe to repeat. [Create issue link](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-links/#api-rest-api-3-issuelink-post)
- **Jira:** links can cross projects. To view one, a user needs the *Link work items* permission in both projects. [Work item permissions](https://support.atlassian.com/jira-cloud-administration/docs/work-item-permissions/)
- Inference: if the factory's Jira account can't see a Blocker in another project, the link might be missing from the response with no error. The factory would then treat the issue as having no Blocker.

### Close reasons

- **GitHub:** a closed issue has the reason `completed`, `not_planned`, or `duplicate`. [Update an issue](https://docs.github.com/en/rest/issues/issues#update-an-issue)
- **Jira:** the default resolutions include Done, Won't do, and Duplicate. An admin can customize them. [Statuses, priorities, and resolutions](https://support.atlassian.com/jira-cloud-administration/docs/what-are-issue-statuses-priorities-and-resolutions/)
- **Jira:** the status and the resolution are separate. Issues in a done status "don't have to have a resolution". [What is a resolution](https://support.atlassian.com/jira-cloud-administration/docs/what-is-a-resolution-in-jira/)
- **Jira:** in a team-managed project, nobody can set or view the resolution by hand. Atlassian's answer is an automation rule that sets it. [Resolution in team-managed projects](https://support.atlassian.com/jira/kb/set-resolution-field-for-team-managed-project-jira-issues/)
- **Jira:** a transition request fails with `400` when it sets a field that isn't on the transition's screen. [Transition issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-transitions-post) The edit call "doesn't check screen configurations". [Edit issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-put)
- Inference: closing a Jira issue with a chosen resolution needs a transition screen with the Resolution field, a workflow rule that sets it, or a second write.

### Links to a pull request on another system

- **Jira, remote link:** a remote issue link holds a URL, a title, and a status icon. A write with the same `globalId` updates the link instead of adding one. [Remote links](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-remote-links/#api-rest-api-3-issue-issueidorkey-remotelink-post)
- **Jira, GitHub for Atlassian app:** the app links a pull request when the issue key is in the commit message, the branch name, or the pull request title. The page doesn't list the pull request body. [Link GitHub development information](https://support.atlassian.com/jira-cloud-administration/docs/use-the-github-for-jira-app/)
- **Jira, development information API:** it's open only to Connect apps, Forge apps, and on-premises integrations that use OAuth. [Development information](https://developer.atlassian.com/cloud/jira/software/rest/api-group-development-information/)
- **GitHub:** the Development section links only GitHub pull requests, and a manual link needs the same repository. [Linking a pull request](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue) For another system, an issue artifact of type `link` can hold a URL. [Issue artifacts](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/using-artifacts-with-issues)
- **GitHub, autolinks:** a repository can turn keys such as `LAB-12` into links to Jira in its pull requests. An admin sets the prefix. [Autolinks](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/configuring-autolinks-to-reference-external-resources)

## Hidden records

| Store | Outside the body | Visible on the issue page | Who can change it |
| --- | --- | --- | --- |
| GitHub label | Yes | Yes | [Triage access or higher](https://docs.github.com/en/organizations/managing-user-access-to-your-organizations-repositories/managing-repository-roles/repository-roles-for-an-organization) |
| GitHub issue field | Yes | Yes, for members and collaborators by default | [Push access](https://docs.github.com/en/rest/issues/issue-field-values) |
| GitHub issue artifact | Yes | Yes | [Anyone who can update the issue](https://docs.github.com/en/rest/issues/artifacts) |
| Jira label | Yes | Yes | [*Edit issues* permission](https://support.atlassian.com/jira-cloud-administration/docs/work-item-permissions/) |
| Jira issue property | Yes | Not documented | [Anyone who can edit the issue, and any app](https://developer.atlassian.com/cloud/jira/platform/jira-entity-properties/#limitations-of-entity-properties) |

- A Jira issue property holds JSON of up to 32,768 characters. The get issue call returns properties when the caller names them. [Set issue property](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-properties/#api-rest-api-3-issue-issueidorkey-properties-propertykey-put), [get issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-get)
- JQL can search a property only after a Connect or Forge app declares an index for it. [Searchable properties](https://developer.atlassian.com/cloud/jira/platform/jira-entity-properties/#making-searchable-entity-properties)
- GitHub's pages disagree about artifacts. The changelog index says generally available on December 10, 2026, and the guide says public preview. [Changelog](https://blog.github.com/changelog/), [guide](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/using-artifacts-with-issues)
- Jira stores a body as Atlassian Document Format. The list of node types has no comment or hidden node. [Document structure](https://developer.atlassian.com/cloud/jira/platform/apis/document/structure/) Inference: an HTML comment would become visible text or be lost.

Inferences:

- Editing the body in the web page can't remove any record in the table. None of them is tamper-proof.
- A Mark that a sweep must search for needs a Jira label or field. An issue property works only for a Mark that the factory reads one issue at a time, unless the Adopter installs an app.

## Credentials

### GitHub

- Every issue call that the factory makes is under the **Issues** repository permission: labels, field values, sub-issues, Dependencies, artifacts, and the timeline. Writes need `issues: write`. [Permissions for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#repository-permissions-for-issues) The same permission can set an issue status. [Who can set a status](https://docs.github.com/en/issues/tracking-your-work-with-issues/learning-about-issues/about-issue-statuses#who-can-set-a-status)
- `GITHUB_TOKEN` is limited to the workflow's own repository, and it expires when the job ends. [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)
- Defining an organization issue field needs the separate **Issue Fields** organization permission. [Permissions for GitHub Apps](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps#organization-permissions-for-issue-fields)

### Jira

| Credential | Lifetime | Acts as | Source |
| --- | --- | --- | --- |
| A person's API token, with or without scopes | 1 to 365 days | That person | [API tokens](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/) |
| A service account's API token, always with scopes | 1 to 365 days | The service account | [Service account tokens](https://support.atlassian.com/user-management/docs/manage-api-tokens-for-service-accounts/) |
| A service account's OAuth 2.0 client ID and secret | Each access token lasts 60 minutes | The service account | [OAuth 2.0 credentials](https://support.atlassian.com/user-management/docs/create-oauth-2-0-credential-for-service-accounts/) |

- **Scopes.** `read:jira-work` covers reads and search. `write:jira-work` covers creates, edits, transitions, properties, links, and comments, and it also allows deleting issues. Atlassian recommends these classic scopes over the granular ones. [Jira scopes](https://developer.atlassian.com/cloud/jira/platform/scopes-for-oauth-2-3LO-and-forge-apps/)
- **User lookup.** Get user needs `read:jira-user` and the *Browse users and groups* global permission. [Get user](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-users/#api-rest-api-3-user-get)
- **Permissions.** Scopes don't override Jira's permissions. [Jira scopes](https://developer.atlassian.com/cloud/jira/platform/scopes-for-oauth-2-3LO-and-forge-apps/) The factory's calls need *Browse projects*, *Create issues*, *Edit issues*, *Transition issues*, *Link issues*, *Add comments*, *Resolve issues*, and *Close issues*. [Work item permissions](https://support.atlassian.com/jira-cloud-administration/docs/work-item-permissions/), [add comment](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-comments/#api-rest-api-3-issue-issueidorkey-comment-post)
- **Address.** A token with scopes works only through `https://api.atlassian.com/ex/jira/{cloudId}`, not through the site's own address. [API tokens](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/)
- **Cost.** An organization gets five free service accounts, and only an organization admin can create one. The same page lists Atlassian Guard Standard or Enterprise under "Who can do this". [Service accounts](https://support.atlassian.com/user-management/docs/understand-service-accounts/)
- **Rate limit.** One issue accepts 20 writes in 2 seconds and 100 writes in 30 seconds. [Rate limiting](https://developer.atlassian.com/cloud/jira/platform/rate-limiting/)
- **Distribution.** Atlassian says that apps that "collect API tokens or instruct customers to create individual 3LO apps" break its security requirements for cloud apps. [Basic auth](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/) The page doesn't say whether an Adopter's own script counts as such an app.

Inferences:

- No Jira token can be limited to one project. The limit comes from the projects that the account can access. An open team-managed project gives the Member role to everyone on the site, so a service account might reach those too.
- Withholding the *Delete issues* permission blocks the delete that `write:jira-work` would otherwise allow.
- A service account gives the cleanest answer to "is this a person", because its account type isn't a regular user's. A person's token makes the factory's own writes look like that person's approval.

## Conflicts with R-FACTORY-011

The documentation contradicts these rules or the reasons for them:

1. **"The Tracker refuses the move when the issue is no longer in that Stage."** GitHub can't do this in one request, because it has no conditional write for issues. Jira can do it only for a transition that starts from exactly one status. An adapter can check first, but a race remains.
2. **"A Sub-task works under any Parent type."** This is false for an Epic in a team-managed project. The rule that opens each Story as a Sub-task can't be met there.
3. **The Blocker rule reads the resolution.** A team-managed project doesn't show the resolution or let a person set it, and a done issue in any project can lack one. The rule doesn't say what a done status with no resolution means. If it means not planned, a finished Blocker never clears.

These reasons are true only by default:

4. **"Jira doesn't close an issue when a GitHub pull request merges."** An Adopter's [workflow trigger](https://support.atlassian.com/jira-cloud-administration/docs/configure-workflow-triggers/), [automation rule](https://support.atlassian.com/cloud-automation/docs/jira-automation-triggers/), or [Smart Commit](https://support.atlassian.com/jira-software-cloud/docs/process-issues-with-smart-commits/) can do it. The closeout job may find the issue already moved.
5. **"A Jira Sub-task always has the Sub-task type."** The name isn't fixed, and a project can have several subtask types. The `subtask` flag is the stable fact.

The documentation supports the other rules about Jira. Labels can't hold a space, a body has no place for an HTML comment, and `Done` and `Duplicate` are default resolutions. Both Trackers can report the facts that the approval rule needs, within the limits in [Approval](#approval).

Two facts touch the map's working design rather than the ADR:

- "An Adopter selects how a Stage is stored" can't include GitHub's issue statuses as the only store.
- "Deterministic jobs are safe to run again" holds for Jira links, remote links, and properties. The documented create calls for issues and comments have no key that stops a duplicate, so a job must look for its earlier write first.

## Points that need a live test

No primary source settles these points.

**Jira:**

1. **A refused transition.** Send the ID of a transition that starts from one status after the issue has left it. Record the code and the message. Then send two at once, and check for `409`.
2. **Status and a second value in one request.** Send a transition with `properties`, and with a label change when the label field isn't on the screen. Check whether both changes land, or neither.
3. **Changelog contents.** Edit the title, the body, a label, the status, and an issue property. Check the field names, and whether the property change appears at all.
4. **Changelog authors.** Make the same change with a service account, a person's token, the default automation rule, and a rule that acts as a person. Compare `accountType` in each entry. Check what an anonymous transition returns.
5. **Setting a resolution.** Try it in the transition and in the edit call, in a company-managed and a team-managed project. Check what the API returns for a team-managed issue that a person moved to Done.
6. **A Blocker that the account can't see.** Link an issue in a hidden project, and check whether the response omits it.
7. **A Sub-task under a team-managed Epic.** The guide describes the web page. Check that the API refuses it too.
8. **Narrow scopes.** Run every factory call with only `read:jira-work` and `write:jira-work`.
9. **Visibility of an issue property.** Check that nothing on the issue page shows it.

**GitHub:**

10. **Two removals of one label.** Remove the same label from two runs at once. Check whether exactly one gets `404`.
11. **Issue fields with `GITHUB_TOKEN`.** Check that it can read and write a field whose visibility is restricted, and that the timeline shows the change.
12. **Issue status events.** Check again for a timeline event when the preview ends.

## Sources that weren't available

- No page was found that lists the fields in Jira's changelog, or that gives the time that Jira keeps it.
- No page was found that describes what the Jira transition call returns for a wrong starting status.
- No page was found that says whether Jira hides or marks a link to an issue that the account can't see.
- No page was found that describes custom issue statuses on GitHub.
