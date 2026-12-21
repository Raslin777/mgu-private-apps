#!/bin/sh
set -ex
unit=virtual-view-feed
sock=/dev/shm/$unit/ctl.sock
trap 'systemctl status "$unit.service" "$unit.socket" || true; systemctl poweroff -ff' EXIT
systemctl --version
node8 --version
getent group 12201 && exit 1
oap=/var/opt/public/oap
reg=$oap/oap_12201/data/apps/virtual_view.json
mkdir -p "$(dirname "$reg")"
chown 0:903 "$oap"
chmod 0710 "$oap"
echo '{"userId":12243}' > "$reg"
chown -R 12201:12201 "$oap/oap_12201"
chmod 3770 "$oap/oap_12201"
chmod 0750 "$oap/oap_12201/data"
chmod 0640 "$reg"
probe() {
    setpriv --reuid=12243 --regid=12243 --groups=12202 node8 /probe.js "$1"
}
cd /etc/systemd/system
mkdir "$unit.service.d"
printf '[Unit]\nStartLimitIntervalSec=600\nStartLimitBurst=2\n' > "$unit.service.d/test.conf"
systemctl daemon-reload
systemctl start "$unit.socket"
probe 'Receiver handshake timeout (ETIMEDOUT)' || true
systemctl status "$unit.service" || true
sleep 8
systemctl show -p ExecMainStatus -p Result "$unit.service" "$unit.socket"
ls -la /dev/shm/$unit/
probe 'Receiver folder present, socket missing (ENOENT)' || true
systemctl stop "$unit.socket" "$unit.service"
cp /candidate/* .
systemctl daemon-reload
systemctl reset-failed
systemctl start "$unit.socket"
probe 'Receiver ready' || true
pid=$(systemctl show -p MainPID --value "$unit.service")
ls -l /proc/$pid/fd
grep -E 'Uid|Gid|Groups' /proc/$pid/status
echo 'PASS boot test'
