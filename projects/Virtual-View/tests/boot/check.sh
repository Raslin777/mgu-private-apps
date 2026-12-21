#!/bin/sh
set -ex
unit=virtual-view-feed
sock=/dev/shm/$unit/ctl.sock
trap 'systemctl status "$unit.service" "$unit.socket" || true; systemctl poweroff -ff' EXIT
systemctl --version
node8 --version
ls -la /var/opt/$unit/current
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
    node8 /probe.js "$1" "${2:-12243}"
}
cd /etc/systemd/system
mkdir "$unit.service.d"
printf '[Unit]\nStartLimitIntervalSec=600\nStartLimitBurst=2\n' > "$unit.service.d/test.conf"
systemctl daemon-reload
systemctl start "$unit.socket"
probe 'Receiver handshake timeout (ETIMEDOUT)'
systemctl status "$unit.service" || true
sleep 8
systemctl show -p ExecMainStatus -p Result "$unit.service" "$unit.socket"
ls -la /dev/shm/$unit/
test "$(systemctl show -p ExecMainStatus --value "$unit.service")" = 216
test "$(systemctl show -p Result --value "$unit.socket")" = service-start-limit-hit
probe 'Receiver folder present, socket missing (ENOENT)'
systemctl stop "$unit.socket" "$unit.service"
cp /candidate/units/* .
cp /candidate/files/$unit /var/opt/$unit/current/
cp /candidate/package/javascript/feed.js /feed.js
printf '[Unit]\nStartLimitIntervalSec=600\nStartLimitBurst=20\n' > "$unit.service.d/test.conf"
systemctl daemon-reload
systemctl reset-failed
systemctl start "$unit.socket"
probe 'Receiver ready'
pid=$(systemctl show -p MainPID --value "$unit.service")
test "$(readlink /proc/$pid/fd/0)" = "$reg"
test "$(awk '/^Uid:/{print $3}' /proc/$pid/status)" = 5000
grep -E 'Uid|Gid|Groups|CapEff' /proc/$pid/status
probe 'Receiver rejected the app identity' 12244
probe 'Receiver ready'
# Simulate a Store reinstall with a new app UID and an atomic replacement.
echo '{"userId":12244}' > "$reg.new"
chmod 0640 "$reg.new"
chown 12201:12201 "$reg.new"
mv "$reg.new" "$reg"
probe 'App registration missing'
probe 'Receiver rejected the app identity'
probe 'Receiver ready' 12244
test "$(systemctl show -p MainPID --value "$unit.service")" != "$pid"
echo 'PASS boot test'
