# Software factory

The software factory runs Claude agents through GitHub Actions to write specs, implement them, and review and fix pull requests. This repository holds the Factory base that every repository running the factory shares.

## Language

**Software factory**:
The GitHub Actions workflows that run Claude agents on a repository to write specs, implement them, and review and fix pull requests. A person decides what to build and merges every pull request.
_Avoid_: bot, automation, pipeline

**Factory base**:
Everything in this repository except the Repository config: the jobs, shared code, prompts, and tests that every repository running the factory shares. It is the package `@nerdit-tech/software-factory`, and it names no adopting repository.
_Avoid_: engine, framework

**Org layer**:
The org-wide rules that apply to every repository that runs the factory. A Repository config can add rules and tighten Org layer rules, but never contradicts them. It doesn't exist yet. It will come from the organization's shared ADR repository.
_Avoid_: global config, defaults

**Repository config**:
The `.factory/` directory in one repository, which holds that repository's settings for the Factory base: tiers, door rules, commands, and prompt context. It imports from the base only through the contract and testing entry points.
_Avoid_: settings, factory config

**Factory role**:
One kind of agent that the factory runs, such as the specifier, implementer, reviewer, or addresser. Each has a prompt, a model, an effort level, and a spend limit.
_Avoid_: agent (reserve for the running process), persona

**Candidate**:
A short issue that describes a change someone wants. It is a note, not a Spec, and a person decides whether to ask for a Spec.
_Avoid_: feature request, suggestion, ticket

**Spec**:
The body of an issue after the specifier expands it. A Spec targets exactly one scope, which the Repository config defines, and never several at once.
_Avoid_: ticket, requirements document, feature request

**Spec scope**:
The behavior that a Spec's user stories, acceptance criteria, and testing decisions require. The Spec's "Out of scope" section is binding. The implementer builds the Spec scope and nothing more, and the reviewer reports anything beyond it.
_Avoid_: requirements, boundary

**Spec template**:
The set and order of sections that a Spec has. A rule in the Repository config picks the template from the Candidate's labels. A bug gets a shorter template than other changes.
_Avoid_: spec format, spec schema

**Stage**:
Where an issue is in the factory's lifecycle. The stage always follows from the issue's labels.
_Avoid_: status, state, phase

**Door**:
A label on a pull request that says how hard the change is to reverse after release. A one-way door changes a repository's published surface or touches a human-review path. It goes to a person, and is never fixed automatically.
_Avoid_: risk level, severity

**Agent step**:
A workflow step that runs a factory job whose manifest credential is `agent`. It is the only step where a model runs and the only step that holds the model credential.
_Avoid_: model step, AI step

**Deterministic job**:
A factory job that holds no model credential. It is safe to run again, so a second run against the same state changes nothing.
_Avoid_: script, plain job
