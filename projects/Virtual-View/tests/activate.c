// Run systemd-socket-activate inside a disposable offline test container.
#include <stdlib.h>
#include <signal.h>
#include <assert.h>
#include <grp.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>
static const char *reg="/var/opt/public/oap/oap_12201/data/apps/virtual_view.json";
static void identity(int uid,int group) {
    gid_t g=group;
    assert(setgroups(1,&g)==0 && setgid(uid)==0 && setuid(uid)==0);
}
static void check(pid_t pid) {
    int status;
    assert(pid>0 && waitpid(pid,&status,0)==pid && WIFEXITED(status) && !WEXITSTATUS(status));
}
static pid_t client(const char *mode) {
    pid_t app=fork();assert(app>=0);
    if(!app) {
        identity(!strcmp(mode,"wrong-user")?12244:12243,12202);
        int overlap=!strcmp(mode,"overlap") || !strcmp(mode,"baseline");
        execl("/node","node",overlap?"/overlap.cjs":"/client.cjs",mode,NULL);
        perror("node exec");_exit(1);
    }
    return app;
}
int main(int argc,char **argv) {
    if(argc==2 && !strcmp(argv[1],"activated")) {
        assert(getenv("LISTEN_FDS") && atoi(getenv("LISTEN_FDS"))==1);
        assert(getenv("LISTEN_PID") && atoi(getenv("LISTEN_PID"))==getpid());
        int baseline=!strcmp(getenv("VV_FIXTURE"),"baseline");
        if(!baseline) {
            int input=open(reg,O_RDONLY);
            if(input>=0) {
                assert(dup2(input,STDIN_FILENO)==STDIN_FILENO);
                if(input!=STDIN_FILENO)close(input);
            } else assert(!strcmp(getenv("VV_FIXTURE"),"missing-registration"));
        }
        identity(5000,baseline?12201:915);
        const char *receiver=baseline ?
            "/baseline" : "/var/opt/virtual-view-feed/current/virtual-view-feed";
        execl(receiver,"virtual-view-feed",NULL);
        perror("receiver exec");return 1;
    }
    assert(argc==3);
    alarm(25);
    const char *mode=argv[1];
    if(!strncmp(mode,"intel",5) || !strncmp(mode,"fail-",5) || !strcmp(mode,"switch")) {
        assert(mkdir("/dev/dri",0755)==0);
        assert(symlink("/dev/null","/dev/dri/renderD128")==0);
    }
    int missing=!strcmp(mode,"missing-socket") || !strcmp(mode,"missing-file");
    if(!strcmp(mode,"missing-file")) assert(mkdir("/dev/shm/virtual-view-feed",0755)==0);
    if(strcmp(mode,"missing-registration")) {
        FILE *f=fopen(reg,"w"); assert(f);
        fprintf(f,"{%5000s\"userId\":12243}","");
        assert(fclose(f)==0 && chown(reg,12201,12201)==0 && chmod(reg,0640)==0);
        if(!strcmp(mode,"untrusted-registration"))assert(chown(reg,12243,12243)==0);
    }
    const char *path=!strcmp(mode,"legacy")?"/run/virtual-view-feed/ctl.sock":argv[2];
    assert(access(path,F_OK)!=0);
    pid_t receiver=0,early=0;
    if(!strcmp(mode,"late")){early=client(mode);usleep(900000);}
    if(!missing) {
        assert(mkdir("/dev/shm/virtual-view-feed",0755)==0);
        receiver=fork(); assert(receiver>=0);
        if(!receiver) {
            execl("/listen","systemd-socket-activate","-l",path,"-E","LD_LIBRARY_PATH=/lib",
                  "-E","VV_FIXTURE","/activate","activated",NULL);
            perror("socket activation");return 1;
        }
        for(int i=0;i<300 && access(path,F_OK)!=0;i++) usleep(10000);
        assert(chown(path,!strcmp(mode,"wrong-owner")?12243:0,12202)==0);
        assert(chmod(path,!strcmp(mode,"denied")?0600:0660)==0);
    }
    check(early?early:client(mode));
    if(!strcmp(mode,"repeat"))for(int i=1;i<24;i++)check(client(mode));
    if(receiver) {
        int status;
        assert(kill(receiver,SIGTERM)==0);
        assert(waitpid(receiver,&status,0)==receiver);
        assert((WIFSIGNALED(status) && WTERMSIG(status)==SIGTERM) ||
               (!strcmp(mode,"missing-registration") && WIFEXITED(status) && !WEXITSTATUS(status)));
    }
    printf("PASS packaged Unix socket test %s\n",mode);
    return 0;
}
