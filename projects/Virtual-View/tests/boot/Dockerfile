FROM node:8.16.2-stretch AS node8
FROM ubuntu:18.04 AS guest
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update -qq && apt-get install -y --no-install-recommends systemd systemd-sysv linux-image-virtual libstdc++6 cpio gzip util-linux
COPY --from=node8 /usr/local/bin/node /usr/bin/node8
COPY files/virtual-view-feed /var/opt/virtual-view-feed/current/virtual-view-feed
COPY package/javascript/feed.js probe.js check.sh init /
COPY units /etc/systemd/system/
COPY virtual-view-feed.* /candidate/
COPY boot.service /etc/systemd/system/
RUN chmod +x /init && ln -s /lib/x86_64-linux-gnu/ld-2.27.so /lib/ld-linux-x86-64.so.2 && \
    echo 'hmi_5000:x:5000:5000::/:/bin/false' >> /etc/passwd && \
    printf 'hmi_5000:x:5000:\nmgu_persist:x:903:hmi_5000\ntm_oap_app:x:12202:\nmgu_ufipc:x:915:\n' >> /etc/group && \
    mkdir /out && cp /boot/vmlinuz-* /out/vmlinuz && \
    find init bin etc lib lib64 sbin usr var run tmp root candidate probe.js check.sh feed.js \
      -path lib/modules -prune -o -path lib/firmware -prune -o -path var/lib/apt -prune -o -print | cpio -o -H newc | gzip -1 > /out/guest.gz
FROM debian:bookworm-slim
RUN apt-get update -qq && apt-get install -y --no-install-recommends qemu-system-x86
COPY --from=guest /out/ /out/
CMD ["timeout","150","qemu-system-x86_64","-nodefaults","-nographic","-serial","stdio","-no-reboot","-m","1024","-cpu","max","-kernel","/out/vmlinuz","-initrd","/out/guest.gz","-append","console=ttyS0 quiet random.trust_cpu=on systemd.unit=boot.service systemd.log_target=console"]
