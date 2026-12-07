---
title: 'Green at every layer, serving nothing'
description: 'Building a Windows reporting service from image to scale set, where every stage passed its own checks and the service still did not run'
pubDate: 2026-12-08
tags: ['azure', 'terraform', 'ansible', 'packer', 'datadog', 'debugging']
ai-assisted: true
---

Last time, a [first-boot script hung for six hours](/blog/the-bootstrap-that-hung-for-six-hours)
installing software on a fresh VM. This time the installs moved out of first boot
entirely and into a prebuilt image. That removed one class of problem and introduced a
different one.

The job was a small Windows service that renders Crystal Reports, running on an Azure
scale set behind an internal load balancer. It took three layers to get there, each in
its own repository with its own pipeline:

| layer | tool | owns |
|---|---|---|
| image | Packer and Ansible | the runtimes, the service, the monitoring agent |
| infrastructure | Terraform | the scale set, load balancer, identity, secrets |
| configuration | Ansible, from a temporary VM inside the network | the keys, the file share, the port, the agent's settings |

Over the following days, every one of those reported success. For most of that time,
nothing answered on the load balancer.

## What each green actually proved

This is the list I should have written down on the first day:

| check | result | what it proved |
|---|---|---|
| image build and publish | passed | the software installed |
| Terraform apply | resources created | the resources exist |
| configuration run, check mode | passed | the instance is reachable and the preflight checks pass |
| monitoring agent health wait | passed | the agent process is up |
| image readiness endpoint | 200 | the process answers HTTP |

None of these asked whether the service could start with its real configuration and
serve a request. Each layer tested itself and stopped at its own edge. The gaps were all
at the edges.

## Check mode skips the step that matters

Configuration changes only run for real from the main branch. Anything else is forced
into Ansible's check mode, which is a sensible guard. The first check-mode run came back
clean: a few changes pending, nothing failed.

The task that did the real work was in the skipped list. It runs a PowerShell script
that maps the file share, writes the service environment, opens the firewall and starts
the service. A script can't be dry-run, so check mode skips it and reports success
anyway.

> Check mode proves the parts that can be checked. The step you can't preview is
> usually the one with the most to go wrong, and it is exactly the one check mode
> leaves out.

## Capacity is not quota

The first real run never reached Ansible. Creating the temporary runner VM failed:

```text
AllocationFailed: We do not have sufficient capacity for the requested VM size in this region
```

My first read was "probably transient", based on the size showing no restrictions for
the subscription. That proves less than it sounds. A restriction list says a size is
*offered* to you, not that there is room for it right now. Quota is a different error
entirely (`QuotaExceeded`, with the limit quoted). And when Azure suggests a different
*size* in the message, more quota for the same size would not help.

It failed the same way twice, so I stopped retrying and changed the size. Then I found the run had already moved
on: a later attempt of the same run had gone through once capacity came back, and I'd
been reading an older attempt's log. A GitHub Actions run keeps every attempt, and the
one you land on isn't always the newest.

## The folder nobody created

The real failure, once Ansible ran, was this:

```text
R:\<app>\Reports is not reachable through \\<account>.file.core.windows.net\<share>.
```

That message covers two different faults: the share can't be mapped, or the share maps
fine and the folder isn't there. The script printed the same line for both.

It was the folder. The script mapped the share and then *required* the reports folder
to exist, deliberately refusing to create it. Nothing else created it either: not
Terraform, not any Ansible role.

A code comment sent me the wrong way first. It said the storage account had shared-key
access disabled and that there was "no working SMB path to this share". That had been
true once. The account had since been changed, and the comment hadn't. Mounting with
the account key works, and an account-key session effectively bypasses file and
directory permissions, so permissions were never the problem.

The fix was one line: create the folder with `-Force` instead of throwing. That also
fixed the error message for free. With `$ErrorActionPreference = 'Stop'`, an unmapped
drive now fails on the folder creation with its own path error, so the two faults
finally read differently.

## "Cannot start service"

With the folder in place, the service refused to start:

```text
Service '<service>' cannot be started ... Cannot start service on computer '.'
```

That message is only a wrapper. The cause was in the Application event log:

```text
You must install or update .NET to run this application.
Framework: 'Microsoft.WindowsDesktop.App', version '<version>' (x64)
No frameworks were found.
```

The service's `runtimeconfig.json` asked for three shared frameworks. The image had the
ASP.NET Core hosting bundle, which carries two of them, `NETCore.App` and
`AspNetCore.App`. It has never included `WindowsDesktop.App`. A web service doesn't need
it. A service that loads Crystal Reports does, because the reporting engine pulls in the
desktop drawing stack.

Worth checking for any .NET service on a server image: read `runtimeconfig.json`, then
compare it with `dotnet --list-runtimes`. If any framework it names isn't installed, the
service won't start, and nothing at build time warns you.

A teammate rebuilt the image with the Desktop runtime. I didn't take that on trust: I
started a throwaway VM from the new version, listed the runtimes, started the service
and watched it reach `Running`. Then I deleted the VM.

## Configured is not sending

The monitoring half looked finished. The role wrote the agent's config, started the
agent, and waited for it to report healthy, which it did. All of that was true. Then I
asked the agent for its status:

```text
Unable to connect to the endpoint: dial tcp <proxy>:<port>: connectex:
A connection attempt failed because the connected party did not properly respond
```

That was the case for every endpoint, covering metrics, logs, traces and even API key
validation. The agent was healthy in the sense of running, and silent in the sense that
mattered.

The agent's traffic was configured to leave through a shared proxy that belonged to
other work and wasn't answering. The agent could still read its API key, because calls
to the instance metadata endpoint were excluded from the proxy. So everything the role
checked at startup passed, while everything the agent actually sent went nowhere.

The fix for this service was to stop routing through the proxy. Before changing
anything, I probed the monitoring vendor's intake hosts from the instance itself. The
HTTP status codes mattered more than the fact that TCP connected. A `403` or `404` on
an unauthenticated request is the vendor's own answer, which means the TLS session
reached them. A firewall in the way would have produced a reset or a timeout. I made
the proxy setting optional rather than deleting it, so going back through the proxy
would be a one-line change.

After the next configuration run, the host appeared in the monitoring
dashboard for the first time.

## Protected only by the order of the steps

What keeps a half-configured instance out of the load balancer? I assumed it was the
readiness probe. So I started a throwaway VM from the image with no configuration and
asked it directly.

The readiness endpoint answered `200` with no key and no reports folder. It only shows
that the process is running. What kept the instance out of the pool was the order of
the deploy script: the service only listens on the load balancer's port, and the
firewall only opens it, at the very end of a complete deploy. Until then the service
listens on localhost only.

That protection is real, but it's one reordering away from disappearing, and nothing
tests it.

## Every reimage is a deploy

The image version is pinned in Terraform, so publishing a new image can't silently
reimage the scale set during an unrelated apply. Rolling out a new image is
deliberate: bump the pin, apply, upgrade the instances, then run the configuration
again.

That last step is the trap. A reimage brings back everything the image contains and
wipes everything the configuration run added: the share mapping, the service
environment, the agent's settings. The instance comes back as a clean copy of the image,
and the image on its own can't serve anything.

I tried to remove one manual step by switching the scale set's upgrade mode from
manual to automatic. It looked like a one-line change. The plan disagreed: in the
`azurerm` provider, upgrade mode can only be set when the scale set is created, so
changing it destroys and replaces the scale set. I reverted it and kept manual mode,
with a small workflow for the upgrade step. Read the plan before calling any provider
setting a one-line change.

The port showed the same seam from another angle. It lived in three places: the
Terraform load balancer rule, an Ansible variable, and a stale default baked into the
image. When the load balancer moved to a new port, Terraform applied cleanly, and the
probe's data simply stopped. The service was still listening on the old port until
someone ran the configuration again.

## Tests and grants that checked nothing

Two smaller findings with the same shape: something that looked like a guarantee but
checked nothing.

The image pipeline's test was meant to confirm that every installer had a pinned
SHA256. It used this pattern:

```powershell
$sources | Should -Match "(?ms)^  ${key}:.*?sha256: [0-9a-f]{64}"
```

Under `(?ms)`, the lazy `.*?` is free to run past the end of the key's own block. With
one installer's checksum emptied, the test still passed, because it matched the
*next* installer's checksum. A tempered token keeps the match inside the block:

```powershell
$sources | Should -Match "(?ms)^  ${key}:(?:(?!^  \w).)*?sha256: [0-9a-f]{64}" -Because $key
```

I proved it the only way that counts: empty one checksum, and watch the old pattern
pass and the new one fail.

The second one was permissions. We'd built narrowly scoped role assignments for the
build agent's managed identity, so it could publish images and nothing else. Partway
through, the pipeline switched to authenticating as a service connection instead. Every
one of those grants kept existing and stopped mattering. Nothing failed, and nothing
warned. One of them had never existed at all: its assignment was refused at apply time,
and publishing worked anyway.

## What I'd take away

**Write down what each green actually proved.** A list of checks next to what each one
proves makes the gaps obvious. Every gap here sat between two layers that each passed.

**Check whether the system works, not whether it's configured.** "The agent is healthy"
and "telemetry arrives" are different checks. So are "the service is installed" and "the
service starts", and "the probe exists" and "the probe means something".

**Errors should say which thing failed.** One message covering two faults cost more time
than either fault did.

**Give an empty result a control.** Twice I nearly concluded something from an empty
result: a role assignment list, and a validation run on a local checkout that turned
out to be several commits behind. Both times the fix was to run the same query somewhere I
knew the answer and see whether I got it.

**Treat a reimage as a deploy.** If configuration is applied after the image, then every
event that replaces the instance has to run that configuration again. Until something
does that automatically, it's a step a person has to remember.

The load balancer's probe went from 0% to 100% availability a few minutes after the
first complete configuration run. It had been reporting 0% for days, and reporting it
correctly, but nothing was alerting on it.
