# Signing NerdLab with SignPath (Windows / Authenticode)

The `.github/workflows/nerdlab-release.yml` workflow is ready to sign `nerdlab.exe`
and `NerdLab-setup.exe` with [SignPath](https://signpath.io) when the secrets
are configured. Without them, the workflow publishes the binaries unsigned and
says so in the run summary.

## 1. SignPath setup (once)

1. Create an account/organization on SignPath and apply for the open-source plan
   (SignPath Foundation) if applicable. Approval is manual on SignPath's side.
2. Install the **SignPath GitHub App** on the `cancunjc` account and give it access to the
   `cancunjc/nerdlab` repository.
3. In SignPath, add the **GitHub.com** *trusted build system* to the organization and
   link it to the project.
4. Create a project (suggested slug `nerdlab`) with its signing policy
   (suggested slug `test-signing` at first; then `release-signing`).
5. Create two **Artifact Configurations** in the project and paste the XML from:
   - slug `nerdlab-exe`: `.signpath/nerdlab-exe.xml`
   - slug `nerdlab-installer`: `.signpath/nerdlab-installer.xml`

   Both use `<zip-file>` as root because `actions/upload-artifact` packages the
   file in a ZIP before sending it to SignPath.
6. Generate a user **API token** with submitter permission on the project and
   policy.

## 2. GitHub repository secrets

In `Settings → Secrets and variables → Actions` of `cancunjc/nerdlab`:

| Secret | Required | Value |
| --- | --- | --- |
| `SIGNPATH_API_TOKEN` | yes | token from the previous step |
| `SIGNPATH_ORGANIZATION_ID` | yes | organization ID on SignPath |
| `SIGNPATH_PROJECT_SLUG` | no | defaults to `nerdlab` |
| `SIGNPATH_SIGNING_POLICY_SLUG` | no | defaults to `test-signing`; use `release-signing` when SignPath approves it |
| `NERDLAB_UPDATE_KEY` | **yes** | key that signs the update manifest (`nerdlab-update.txt`): the contents of `%USERPROFILE%\.nerdlab\update-signing.key` created by `nerdlab\update-key.ps1`. Without it the workflow fails: the updater does not install unsigned releases. Not from SignPath |
| `GITLAB_TOKEN` | no | GitLab token to also publish a copy of the release on GitLab |

In `Settings → Variables → Actions` (optional, for GitLab):

| Variable | Default |
| --- | --- |
| `GITLAB_URL` | `https://gitlab.com` |
| `GITLAB_PROJECT` | `cancunjc/nerdlab` |

The GitLab project must be **public** and have the same code/tags as GitHub. The
updater reads GitHub; GitLab only helps if someone points their `updater.json` there.
If GitLab is on another host, create the project with that path or adjust the workflow.

## 3. How the release signs

When a `v*` tag is pushed:

1. Builds `nerdlab.exe` in release mode.
2. If SignPath is configured, uploads `nerdlab.exe` as an artifact, requests the
   signature (`artifact-configuration-slug: nerdlab-exe`) and replaces the exe with the signed one.
3. Builds `NerdLab-setup.exe` with the already signed exe inside (and herdr-core bundled).
4. If SignPath is configured, signs the installer too
   (`artifact-configuration-slug: nerdlab-installer`).
5. Computes `nerdlab.exe.sha256` and `NerdLab-setup.exe.sha256` **from the final files**.
6. Writes and signs `nerdlab-update.txt` (`nerdlab\sign-update.ps1`, `NERDLAB_UPDATE_KEY` secret).
7. Creates the GitHub release with the six assets.
8. If `GITLAB_TOKEN` exists, publishes a copy of the release on GitLab with those assets.

The first time with SignPath, use `SIGNPATH_SIGNING_POLICY_SLUG=test-signing` to
test the whole flow; when SignPath approves the release policy, change the
secret to `release-signing`.

## Notes

- SignPath may require manual approval of each signing request; the workflow
  waits up to 60 minutes (`wait-for-completion-timeout-in-seconds: 3600`).
- The XML configuration file must match the file name inside the ZIP exactly
  (`nerdlab.exe`, `NerdLab-setup.exe`).
- Verify the signature on Windows:
  `Get-AuthenticodeSignature .\NerdLab-setup.exe | Format-List Status, SignerCertificate`
