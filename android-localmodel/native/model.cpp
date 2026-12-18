#include <jni.h>
#include <algorithm>
#include "llama.h"
#include <vector>
#include <string>
#include <memory>
#include <stdexcept>
#include <mutex>
static std::once_flag once;
extern "C" JNIEXPORT jbyteArray JNICALL Java_dev_substrate_localmodel_preview_AskActivity_infer(JNIEnv *env,jclass,jstring path,jbyteArray input,jobject stopped) {
 try {
  const char *p=env->GetStringUTFChars(path,nullptr);if(!p)throw std::runtime_error("Invalid path");
  std::string model_path(p);env->ReleaseStringUTFChars(path,p);
  int count=env->GetArrayLength(input);if(count<1||count>6000)throw std::runtime_error("Prompt too long");
  std::string user(count,'\0');env->GetByteArrayRegion(input,0,count,reinterpret_cast<jbyte*>(user.data()));
  auto cls=env->GetObjectClass(stopped);auto mid=env->GetMethodID(cls,"get","()Z");
  auto cancel=[&](){return env->CallBooleanMethod(stopped,mid)==JNI_TRUE;};
  if(cancel())throw std::runtime_error("Canceled");
  std::call_once(once,[]{llama_backend_init();});
  auto mp=llama_model_default_params();mp.n_gpu_layers=0;
  std::unique_ptr<llama_model,decltype(&llama_model_free)> model(llama_model_load_from_file(model_path.c_str(),mp),llama_model_free);
  if(!model)throw std::runtime_error("Unable to load verified model");
  auto vocab=llama_model_get_vocab(model.get());
  std::vector<llama_token> tokens;
  auto add=[&](const std::string&s,bool special){
   int n=-llama_tokenize(vocab,s.data(),s.size(),nullptr,0,false,special);
   if(n<1||n>1024)throw std::runtime_error("Prompt token limit");
   size_t start=tokens.size();tokens.resize(start+n);
   if(llama_tokenize(vocab,s.data(),s.size(),tokens.data()+start,n,false,special)!=n)throw std::runtime_error("Tokenizer error");
  };
  add("<|im_start|>system\nYou are a small offline assistant using Qwen2.5 by Qwen. Answer briefly and honestly. You have no internet or tools.<|im_end|>\n<|im_start|>user\n",true);
  add(user,false);add("<|im_end|>\n<|im_start|>assistant\n",true);
  if(tokens.size()>900)throw std::runtime_error("Prompt exceeds 900 tokens");
  auto cp=llama_context_default_params();cp.n_ctx=1024;cp.n_batch=tokens.size();cp.n_ubatch=std::min<size_t>(tokens.size(),256);cp.n_threads=2;cp.n_threads_batch=2;
  std::unique_ptr<llama_context,decltype(&llama_free)> ctx(llama_init_from_model(model.get(),cp),llama_free);
  if(!ctx)throw std::runtime_error("Unable to allocate model context");
  std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(llama_sampler_init_greedy(),llama_sampler_free);
  std::unique_ptr<llama_batch_ext,decltype(&llama_batch_ext_free)> batch(llama_batch_ext_init(ctx.get()),llama_batch_ext_free);
  if(!sampler||!batch)throw std::runtime_error("Unable to allocate sampler");
  auto set=[&](const llama_token *v,int n,int pos){llama_batch_ext_clear(batch.get());for(int i=0;i<n;++i){auto idx=llama_batch_ext_add_token(batch.get(),0,v[i]);llama_pos p=pos+i;if(idx<0||!llama_batch_ext_set_pos(batch.get(),idx,&p))throw std::runtime_error("Batch error");}if(!llama_batch_ext_set_output_logits(batch.get(),n-1,true))throw std::runtime_error("Logits error");};
  set(tokens.data(),tokens.size(),0);int position=tokens.size();std::string output;
  for(int i=0;i<96 && position<1024;++i){
   if(cancel())throw std::runtime_error("Canceled");
   if(llama_process(ctx.get(),LLAMA_PROCESS_TYPE_DECODE,batch.get()))throw std::runtime_error("Model decode failed");
   llama_token next=llama_sampler_sample(sampler.get(),ctx.get(),-1);
   if(llama_vocab_is_eog(vocab,next))break;
   char buf[512];int n=llama_token_to_piece(vocab,next,buf,sizeof(buf),0,false);
   if(n<0||n>512||output.size()+n>16384)throw std::runtime_error("Output limit");
   output.append(buf,n);set(&next,1,position++);
  }
  if(cancel())throw std::runtime_error("Canceled");
  if(output.empty())throw std::runtime_error("Model returned no text");
  jbyteArray result=env->NewByteArray(output.size());if(result)env->SetByteArrayRegion(result,0,output.size(),reinterpret_cast<const jbyte*>(output.data()));return result;
 }catch(const std::exception &e){if(!env->ExceptionCheck())env->ThrowNew(env->FindClass("java/lang/RuntimeException"),e.what());return nullptr;}
}