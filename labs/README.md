# labs: practice on a local cluster

A script prepares the cluster and breaks something; you find the cause and fix it by hand, using the matching walkthrough on the page.

You need Docker, `kind` and `kubectl` (macOS: `brew install kind kubectl`).

```bash
./labs/cluster.sh up        # cluster cka-labs: 1 control plane + 2 workers
./labs/dns.sh start         # random variant; or a specific one: start 2
./labs/dns.sh check         # is it solved?
./labs/dns.sh solution      # the commands that solve it
./labs/dns.sh reset         # back to the original state
./labs/cluster.sh down      # delete the cluster
```

The scripts touch only the `kind-cka-labs` context, whatever context is currently selected. One lab is active at a time: starting another one resets the previous one first.

| Script | Variants |
|---|---|
| `node.sh` | 1 kubelet stopped · 2 error in config.yaml · 3 bad startup flag · 4 wrong API address · 5 containerd down · 6 no CNI |
| `cplane.sh` | 1 kube-apiserver · 2 etcd · 3 kube-scheduler · 4 controller-manager · 5 wrong staticPodPath · 6 expired certificate |
| `service.sh` | 1 selector · 2 targetPort · 3 readiness probe · 4 NetworkPolicy · 5 NodePort already taken |
| `podstate.sh` | 1 Pending · 2 ImagePullBackOff · 3 CreateContainerConfigError · 4 CrashLoopBackOff · 5 OOMKilled · 6 Running but not Ready |
| `dns.sh` | 1 wrong zone · 2 Corefile syntax · 3 kube-dns selector · 4 no CoreDNS pods · 5 egress policy without DNS |
| `kproxy.sh` | 1 invalid mode · 2 DaemonSet without pods · 3 wrong image · 4 wrong API address |
| `etcd.sh` | 1 snapshot and restore · 2 bring back a deleted namespace · 3 typo in hostPath |
| `rbac.sh` | 1 from scratch · 2 wrong subject · 3 wrong API group |
| `netpol.sh` | 1 from scratch · 2 DNS lost after an egress policy · 3 service port instead of pod port |
| `gateway.sh` | 1 move an Ingress · 2 wrong class · 3 missing backend · 4 wrong parentRef |
| `rollout.sh` | 1 update and rollback · 2 stuck rollout |
| `sched.sh` | 1 from scratch · 2 missing toleration · 3 CPU request too large |
| `config.sh` | 1 from scratch · 2 wrong key · 3 ConfigMap in another namespace · 4 stale variable |
| `storage.sh` | 1 class mismatch · 2 typo in claimName · 3 Released volume |

The walkthroughs say `ssh cp-1` and `ssh node-1`. Here it is `docker exec -it cka-labs-control-plane bash` and `docker exec -it cka-labs-worker bash`.

`gateway.sh` starts [cloud-provider-kind](https://github.com/kubernetes-sigs/cloud-provider-kind) in the container `cka-labs-cpk`. It mounts the Docker socket and serves every kind cluster on the machine; `reset` removes it.

## Self-test

```bash
./labs/selftest.sh              # every variant of every lab
./labs/selftest.sh dns rbac     # only these
```

For each variant the self-test runs `start`, makes sure that `check` fails, runs exactly the commands that `solution` prints (for etcd, their equivalent), and waits for `check` to pass. The log is `labs/selftest.log`.

## How it was tested

All results are from 2026-12-27. "Live" means the full self-test cycle: broken, detected, fixed with the printed solution, verified.

| Labs | Result |
|---|---|
| `rbac`, `netpol`, `rollout`, `sched`, `config`, `storage`, `service`, `podstate`, `dns` (34 variants) | Live on a three-node k3s v1.37.4 cluster |
| `kproxy` (4) | Live on the same cluster with kube-proxy v1.37.0 deployed by kubeadm |
| `node` (6), `cplane` (6), `gateway` (4) | Live on kind (macOS, node v1.37.0). `gateway` also passed on k3s with Traefik. After that run variants 1 and 2 of `cplane` got one more wait before the task is shown |
| `etcd` (3) | Live on kind: 1 and 2 passed, 3 failed because the API server came back later than the script waited. Fixed by restarting the kubelet; **the fix has not run on kind yet** |

k3s has no systemd units for the kubelet and no static pods for the control plane, so `node`, `cplane` and `etcd` can only be tested on kind:

```bash
./labs/selftest.sh etcd cplane
```
