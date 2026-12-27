#!/usr/bin/env bash
# Practice for the "PV and PVC: why a claim does not bind" walkthrough. Commands: start [1-3] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=storage
TITLE="PV and PVC: why a claim does not bind"
COUNT=3
NS=data

pv() {
  k apply -f - >/dev/null <<'YAML'
apiVersion: v1
kind: PersistentVolume
metadata: {name: pv-data}
spec:
  capacity: {storage: 1Gi}
  accessModes: [ReadWriteOnce]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual
  hostPath: {path: /var/lib/cka-pv-data, type: DirectoryOrCreate}
YAML
}

pvc() { # pvc <class>
  k -n "$NS" apply -f - >/dev/null <<YAML
apiVersion: v1
kind: PersistentVolumeClaim
metadata: {name: data}
spec:
  storageClassName: $1
  accessModes: [ReadWriteOnce]
  resources: {requests: {storage: 1Gi}}
YAML
}

pod() { # pod <claim>
  k -n "$NS" apply -f - >/dev/null <<YAML
apiVersion: v1
kind: Pod
metadata: {name: db}
spec:
  terminationGracePeriodSeconds: 1
  containers:
  - name: db
    image: busybox:1.36
    command: [sleep, "360000"]
    volumeMounts: [{name: data, mountPath: /data}]
  volumes:
  - name: data
    persistentVolumeClaim: {claimName: $1}
YAML
}

pvc_bound() { [ "$(jp "$NS" pvc/data '{.status.phase}/{.spec.volumeName}')" = Bound/pv-data ]; }
pv_phase() { [ "$(k get pv pv-data -o jsonpath='{.status.phase}')" = "$1" ]; }
pod_event() { k -n "$NS" get events --field-selector involvedObject.name=db | grep -q FailedScheduling; }

setup() {
  new_ns "$NS"
  pv
  case "$1" in
    1) pvc fast; pod data ;;
    2) pvc manual; pod dat; wait_for "the claim is Bound" 60 pvc_bound ;;
    3)
      pvc manual
      wait_for "the claim is Bound" 60 pvc_bound
      k -n "$NS" delete pvc data >/dev/null
      wait_for "the volume is Released" 60 pv_phase Released
      pvc manual
      pod data
      ;;
  esac
  wait_for "the pod is not scheduled" 60 pod_event
}

task() {
  say "In namespace $NS pod db does not start. Volume pv-data was prepared for it."
  case "$1" in
    1) say "Bind claim data to pv-data and get the pod Running. The volume spec must not change." ;;
    2) say "Find the cause and get the pod Running with claim data." ;;
    3) say "Claim data was deleted and created again, and now it stays Pending. Bind it to pv-data; keep the volume object." ;;
  esac
}

verify() {
  test_that "claim data is Bound to pv-data" pvc_bound
  test_that "pod db is Running" eq "$(jp "$NS" pod/db '{.status.phase}')" Running
  test_that "the pod uses claim data" eq "$(jp "$NS" pod/db '{.spec.volumes[?(@.name=="data")].persistentVolumeClaim.claimName}')" data
  test_that "pv-data still has class manual" eq "$(k get pv pv-data -o jsonpath='{.spec.storageClassName}')" manual
}

fix() {
  case "$1" in
    1) cat <<'TXT'
kubectl -n data get pod db -o yaml > /tmp/db.yaml
kubectl -n data delete pod db --now
kubectl -n data delete pvc data                            # storageClassName cannot be changed in place
kubectl -n data apply -f - <<'YAML'
apiVersion: v1
kind: PersistentVolumeClaim
metadata: {name: data}
spec:
  storageClassName: manual
  accessModes: [ReadWriteOnce]
  resources: {requests: {storage: 1Gi}}
YAML
kubectl replace --force -f /tmp/db.yaml
kubectl -n data wait --for=condition=Ready pod/db --timeout=120s
TXT
      ;;
    2) cat <<'TXT'
kubectl -n data get pod db -o yaml | sed 's/claimName: dat$/claimName: data/' > /tmp/db.yaml
kubectl replace --force -f /tmp/db.yaml                    # volumes of an existing pod cannot be changed
kubectl -n data wait --for=condition=Ready pod/db --timeout=120s
TXT
      ;;
    3) cat <<'TXT'
kubectl get pv pv-data                                     # Released: claimRef still holds the old claim
kubectl patch pv pv-data --type=json -p='[{"op":"remove","path":"/spec/claimRef"}]'
kubectl -n data wait --for=condition=Ready pod/db --timeout=180s
TXT
      ;;
  esac
}

cleanup() {
  del_ns "$NS"
  k delete pv pv-data --ignore-not-found --timeout=60s >/dev/null
}

run_lab "$@"
