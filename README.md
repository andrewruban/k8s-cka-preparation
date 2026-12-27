# k8s-cka-preparation

Preparation for the CKA (Certified Kubernetes Administrator) exam: an interactive page with visual walkthroughs of typical tasks, and scripts that break a local cluster so that you can fix it by hand.

- **Page:** https://andrewruban.github.io/k8s-cka-preparation/ ([Russian version](https://andrewruban.github.io/k8s-cka-preparation/ru/)). It is a single self-contained file, so you can also open `docs/index.html` locally.
- **Practice:** [`labs/`](labs/README.md), one script per walkthrough, on a local [kind](https://kind.sigs.k8s.io/) cluster.

## Quick start

```bash
brew install kind kubectl       # plus Docker Desktop, OrbStack or colima
./labs/cluster.sh up            # kind cluster: 1 control plane + 2 workers
./labs/etcd.sh start            # prepares a task and breaks something (random variant)
                                # ...find the cause and fix it, with the walkthrough at hand...
./labs/etcd.sh check            # is it solved?
./labs/etcd.sh solution         # if you are stuck
./labs/etcd.sh reset            # back to the original state
```

## What is on the page

| Domain | Weight | Walkthrough | Lab |
|---|---|---|---|
| Troubleshooting | 30% | Node NotReady | `node.sh` |
| | | Broken control plane component | `cplane.sh` |
| | | Service does not respond | `service.sh` |
| | | Pod does not start: what the status means | `podstate.sh` |
| | | Cluster DNS does not work | `dns.sh` |
| | | kube-proxy does not program services | `kproxy.sh` |
| Cluster architecture | 25% | etcd: snapshot and restore | `etcd.sh` |
| | | Upgrading a kubeadm cluster | none, see [below](#limitations) |
| | | RBAC: who can do what, and where | `rbac.sh` |
| Services and networking | 20% | NetworkPolicy: who can reach whom | `netpol.sh` |
| | | Moving an Ingress to Gateway API | `gateway.sh` |
| Workloads and scheduling | 15% | Rolling update and rollback | `rollout.sh` |
| | | Scheduling: taints, tolerations, affinity | `sched.sh` |
| | | ConfigMap and Secret: variables and files | `config.sh` |
| Storage | 10% | PV and PVC: why a claim does not bind | `storage.sh` |

There is also an overview, "Cluster map". Each walkthrough has an exam-style task, a diagram that changes with every step, the solution with commands and manifests, typical mistakes and a final check. **54 failure cards** share one format: what you see → find the cause → fix it → check it. Interactive models cover NetworkPolicy (AND/OR semantics), rolling updates, scheduler filters, PV/PVC binding, RBAC scope and Ingress to Gateway API field mapping.

Progress and the theme are stored in the `localStorage` of your browser.

## Limitations

- Command output in the cards is typical and shortened. Wording may differ between versions, so look for the key phrase: a path, a port, a flag name.
- There is no lab for the kubeadm upgrade: kind nodes are not upgraded with packages. Use virtual machines (Lima, Multipass) for that task.
- The content targets Kubernetes v1.37 and was compared with the kubernetes.io documentation on 2026-12-27. Check the exam version on the Linux Foundation page before you sit the exam.
- How each lab was tested is described in [`labs/README.md`](labs/README.md#how-it-was-tested).

## Repository layout

```
docs/index.html      the built page, English (served by GitHub Pages)
docs/ru/index.html   the built page, Russian
src/en, src/ru       page sources: shell.html, the diagram engine, walkthroughs, models
build.py             builds src -> docs
tests/logic.js       checks the models and data integrity
labs/                practice scripts
```

## Changing the content

```bash
python3 build.py        # rebuild both languages
node tests/logic.js     # check the models and the data
```

You need only Python 3 and Node.js, there are no dependencies. A walkthrough is an object in `src/<lang>/data*.js`; a failure card is an object with the fields `why`, `see`, `find`, `fix` and `check`. Change both languages together.

## Improvements

- [x] Translate the page and the README into English.
- [x] Practice preparation scripts: one per walkthrough.
- [ ] A lab for the kubeadm upgrade on virtual machines.
