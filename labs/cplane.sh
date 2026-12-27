#!/usr/bin/env bash
# Practice for the "Broken control plane component" walkthrough. Commands: start [1-6] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=cplane
TITLE="Broken control plane component"
COUNT=6
NS=cplane-lab
M=/etc/kubernetes/manifests
PKI=/etc/kubernetes/pki

running() { on_cp "crictl ps --name '^$1\$' -q | grep -q ."; }
stop_cp() { on_cp "crictl ps --name '^$1\$' -q | xargs -r crictl stop"; }
cp_sed() { on_cp "sed -i '$1' $2 && grep -q -- '$3' $2"; }
sa_ready() { k -n "$NS" get sa default; }

expire_cert() {
  on_cp "P=$PKI"'
    W=$(mktemp -d)
    openssl x509 -in $P/apiserver.crt -noout -ext subjectAltName | tail -1 | sed "s/IP Address:/IP:/g; s/^ */subjectAltName=/" > $W/ext
    printf "keyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:FALSE\n" >> $W/ext
    openssl req -new -key $P/apiserver.key -subj /CN=kube-apiserver -out $W/csr
    : > $W/index; echo 1000 > $W/serial
    printf "[ca]\ndefault_ca=d\n[d]\ndatabase=%s/index\nserial=%s/serial\nnew_certs_dir=%s\ndefault_md=sha256\npolicy=p\n[p]\ncommonName=supplied\n" $W $W $W > $W/cnf
    openssl ca -batch -config $W/cnf -cert $P/ca.crt -keyfile $P/ca.key -in $W/csr -extfile $W/ext -startdate 20250101000000Z -enddate 20260101000000Z -notext -out $W/crt 2>/dev/null
    cp $W/crt $P/apiserver.crt
    rm -rf $W'
}

# A new workload goes the whole way: controller-manager, scheduler, kubelet.
workload_ok() {
  local name=check-$RANDOM i=0 rc=1
  bb "$NS" "$name" 1 "$SLEEP" || return 1
  while [ "$i" -lt 12 ]; do
    if deploy_ready "$NS" "$name"; then rc=0; break; fi
    i=$((i + 1))
  done
  k -n "$NS" delete deploy "$name" --wait=false
  return "$rc"
}

setup() {
  new_ns "$NS"
  wait_for "the namespace is ready" 60 sa_ready
  case "$1" in
    1) cp_sed 's#--client-ca-file=/etc/kubernetes/pki/ca.crt#--client-ca-file=/etc/kubernetes/pki/ca.cert#' "$M/kube-apiserver.yaml" 'pki/ca.cert' ;;
    2) cp_sed 's#--cert-file=/etc/kubernetes/pki/etcd/server.crt#--cert-file=/etc/kubernetes/pki/etcd/server-cert.crt#' "$M/etcd.yaml" 'server-cert.crt' ;;
    3) cp_sed 's#--kubeconfig=/etc/kubernetes/scheduler.conf#--kubeconfig=/etc/kubernetes/scheduler.config#' "$M/kube-scheduler.yaml" 'scheduler.config' ;;
    4) cp_sed 's#path: /etc/kubernetes/pki$#path: /etc/kubernetes/pkii#' "$M/kube-controller-manager.yaml" 'pkii' ;;
    5)
      cp_sed 's#^staticPodPath: .*#staticPodPath: /etc/kubernetes/manifest#' /var/lib/kubelet/config.yaml 'kubernetes/manifest$'
      on_cp 'systemctl restart kubelet'
      sleep 5
      local c
      for c in kube-scheduler kube-controller-manager kube-apiserver etcd; do
        on_cp "crictl pods --namespace kube-system --name '^$c-' -q | xargs -r crictl stopp >/dev/null"
      done
      ;;
    6)
      expire_cert
      stop_cp kube-apiserver >/dev/null
      ;;
  esac
  case "$1" in
    3 | 4)
      local comp=kube-scheduler
      [ "$1" = 4 ] && comp=kube-controller-manager
      sleep 5
      wait_for "$comp went down" 180 broken running "$comp"
      wait_for "the API responds" 60 api_ready
      bb "$NS" app 2 "$SLEEP"
      ;;
    *)
      wait_for "the API stopped responding" 180 broken api_ready
      if [ "$1" = 1 ]; then wait_for "kube-apiserver went down" 120 broken running kube-apiserver; fi
      if [ "$1" = 2 ]; then wait_for "etcd went down" 120 broken running etcd; fi
      ;;
  esac
}

task() {
  case "$1" in
    3 | 4)
      say "In namespace $NS Deployment app (2 replicas) was created, but no pod starts."
      say "The Deployment itself is fine. Find the cause and fix it."
      ;;
    *) say "After maintenance on the control plane, kubectl get nodes fails. Restore the cluster." ;;
  esac
  say "Node:     docker exec -it $CP bash"
}

verify() {
  local c
  test_that "the API responds" api_ready
  for c in etcd kube-apiserver kube-controller-manager kube-scheduler; do test_that "$c is running" running "$c"; done
  test_that "all nodes are Ready" all_nodes_ready
  if [ "$1" = 6 ]; then test_that "the API certificate is valid" on_cp "openssl x509 -in $PKI/apiserver.crt -noout -checkend 86400"; fi
  case "$1" in 3 | 4) test_that "Deployment app is ready" deploy_ready "$NS" app ;; esac
  if [ "$FAILED" -eq 0 ]; then test_that "a new pod starts" workload_ok; fi
}

fix() {
  case "$1" in
    1) say "docker exec $CP sed -i 's#pki/ca.cert#pki/ca.crt#' $M/kube-apiserver.yaml" ;;
    2) say "docker exec $CP sed -i 's#etcd/server-cert.crt#etcd/server.crt#' $M/etcd.yaml" ;;
    3) say "docker exec $CP sed -i 's#scheduler.config#scheduler.conf#' $M/kube-scheduler.yaml" ;;
    4) say "docker exec $CP sed -i 's#path: /etc/kubernetes/pkii#path: /etc/kubernetes/pki#' $M/kube-controller-manager.yaml" ;;
    5)
      say "docker exec $CP sed -i 's#^staticPodPath: .*#staticPodPath: /etc/kubernetes/manifests#' /var/lib/kubelet/config.yaml"
      say "docker exec $CP systemctl restart kubelet"
      ;;
    6)
      say "docker exec $CP kubeadm certs check-expiration || true"
      say "docker exec $CP kubeadm certs renew apiserver"
      say "docker exec $CP bash -c 'crictl stop \$(crictl ps --name kube-apiserver -q)'      # kubelet starts it again"
      ;;
  esac
}

cp_running() {
  local c
  for c in etcd kube-apiserver kube-controller-manager kube-scheduler; do running "$c" || return 1; done
}

cleanup() {
  if has_backup; then
    if ! on_cp "openssl x509 -in $PKI/apiserver.crt -noout -checkend 0" >/dev/null 2>&1; then
      on_cp "cp -a $NS_STATE/orig/pki/apiserver.crt $NS_STATE/orig/pki/apiserver.key $PKI/"
      stop_cp kube-apiserver >/dev/null
    fi
    restore_node "$CP"
    wait_for "the control plane is running" 240 cp_running
    wait_for "the API responds" 240 api_ready
    wait_for "nodes are Ready" 180 all_nodes_ready
    on_cp 'rm -rf /etc/kubernetes/pkii'
  fi
  del_ns "$NS"
}

run_lab "$@"
