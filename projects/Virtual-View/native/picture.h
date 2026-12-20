#pragma once
#include <wels/codec_api.h>

// One complete picture per call. OpenH264 can keep a high-profile picture
// in its reorder queue even with DecodeFrameNoDelay. Drain that one picture
// now so a later camera mode tag cannot be associated with earlier pixels.
static int decodePicture(ISVCDecoder *codec,const unsigned char *data,int n,
                         unsigned char **planes,SBufferInfo &out) {
    int rc=codec->DecodeFrameNoDelay(data,n,planes,&out);
    if (rc!=dsErrorFree || out.iBufferStatus) return rc;
    int held=0;
    if (codec->GetOption(DECODER_OPTION_NUM_OF_FRAMES_REMAINING_IN_BUFFER,&held)!=0 || held!=1)
        return dsFramePending;
    int end=1;
    if (codec->SetOption(DECODER_OPTION_END_OF_STREAM,&end)!=0) return dsInvalidArgument;
    rc=codec->FlushFrame(planes,&out);
    end=0;
    if (codec->SetOption(DECODER_OPTION_END_OF_STREAM,&end)!=0) return dsInvalidArgument;
    return rc;
}
