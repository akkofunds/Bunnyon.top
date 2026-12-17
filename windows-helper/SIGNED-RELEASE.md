# Signed helper release (not enabled)

The Mac browser remains on Bunnyon.top. The Windows helper is a separate executable. The previously built unsigned helper is not the signed release. Do not bypass Windows security warnings, replace them with self-signed certificates, or treat a hash as proof of publisher trust.

## One-time maintainer setup

1. Set up a verified publisher and a **Public Trust** profile in [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart). Review pricing first. The publisher must complete verification directly with Microsoft.
2. Create a protected `windows-signing` GitHub environment restricted to `main` (with a required reviewer if supported by the repository plan). Configure [GitHub OIDC for Azure](https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect), binding the federated subject to that environment, and grant only the signer role scoped to the certificate profile. Do not create a shared client secret or commit private keys.
3. In that environment set `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_SUBSCRIPTION_ID` as secrets. Set the endpoint, account, profile, and exact Authenticode publisher subject as the variables listed in `signing-workflow.example.yml`. Copy the reviewed template to `.github/workflows/windows-signing.yml` only when these safeguards are ready.
4. Dispatch the workflow on `main`. The unsigned build job has no signing credentials. Download the **Bunny-Windows-signed** artifact only if the signer and timestamp verification passed. Do not redistribute the unsigned intermediate.

Signing identifies the publisher and protects file integrity; SmartScreen or managed-device policy can still show a warning. Verify the exact Windows message if a signed build is also blocked. The process has not been run against a verified publisher account yet.
