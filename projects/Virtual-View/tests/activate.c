// Stand in for socket activation inside the disposable test container.
#include <assert.h>
#include <grp.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>
static void identity(int uid,int group) {
    gid_t g=group;
    assert(setgroups(1,&g)==0 && setgid(uid)==0 && setuid(uid)==0);
}
static void check(pid_t pid) {
    int status;
    assert(pid>0 && waitpid(pid,&status,0)==pid && WIFEXITED(status) && !WEXITSTATUS(status));
}
int main(int argc,char **argv) {
    assert(argc==2);
    alarm(12);
    const char *mode=argv[1];
    if(!strncmp(mode,"intel",5) || !strncmp(mode,"fail-",5) || !strcmp(mode,"switch")) {
        assert(mkdir("/dev/dri",0755)==0);
        assert(symlink("/dev/null","/dev/dri/renderD128")==0);
    }
    int missing=!strcmp(mode,"missing-socket");
    const char *reg="/var/opt/public/oap/oap_12201/data/apps/virtual_view.json";
    if(strcmp(mode,"missing-registration")) {
        FILE *f=fopen(reg,"w"); assert(f);
        fprintf(f,"{%5000s\"userId\":12243}","");
        assert(fclose(f)==0 && chown(reg,12201,12201)==0 && chmod(reg,0640)==0);
    }
    pid_t receiver=0;
    if(!missing) {
        struct sockaddr_un addr={.sun_family=AF_UNIX,.sun_path="/run/virtual-view-feed/ctl.sock"};
        int fd=socket(AF_UNIX,SOCK_STREAM,0); assert(fd>=3);
        assert(bind(fd,(struct sockaddr*)&addr,sizeof(addr))==0 && listen(fd,1)==0);
        assert(chown(addr.sun_path,0,12202)==0 && chmod(addr.sun_path,0660)==0);
        receiver=fork(); assert(receiver>=0);
        if(!receiver) {
            if(fd!=3) {assert(dup2(fd,3)==3);close(fd);}
            identity(5000,12201);
            execl("/var/opt/virtual-view-feed/current/virtual-view-feed","virtual-view-feed",NULL);
            perror("receiver exec");return 1;
        }
        close(fd);
    }
    pid_t app=fork();assert(app>=0);
    if(!app) {
        identity(!strcmp(mode,"wrong-user")?12244:12243,12202);
        execl("/node","node","/client.cjs",mode,NULL);
        perror("node exec");return 1;
    }
    check(app);
    if(receiver) check(receiver);
    printf("PASS packaged Unix socket test %s\n",mode);
    return 0;
}
