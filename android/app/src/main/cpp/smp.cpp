// تشغيل Node جوه عملية البنك (مرة واحدة لكل عملية — حدود libnode)
#include <jni.h>
#include <string>
#include <vector>
#include <cstring>
#include <cstdlib>
#include "node.h"
extern "C" JNIEXPORT jint JNICALL Java_com_menftours_smartphone_BankService_startNode(JNIEnv *env, jclass, jobjectArray args, jobjectArray vars) {
  for (jsize i = 0; i + 1 < env->GetArrayLength(vars); i += 2) {
    auto k = (jstring) env->GetObjectArrayElement(vars, i), v = (jstring) env->GetObjectArrayElement(vars, i + 1);
    const char *ck = env->GetStringUTFChars(k, nullptr), *cv = env->GetStringUTFChars(v, nullptr);
    setenv(ck, cv, 1); env->ReleaseStringUTFChars(k, ck); env->ReleaseStringUTFChars(v, cv);
  }
  std::vector<std::string> a; size_t n = 0; jsize c = env->GetArrayLength(args);
  for (jsize i = 0; i < c; i++) { auto s = (jstring) env->GetObjectArrayElement(args, i); const char *p = env->GetStringUTFChars(s, nullptr); a.emplace_back(p); n += a.back().size() + 1; env->ReleaseStringUTFChars(s, p); }
  // libuv محتاج argv في ذاكرة متصلة
  char *buf = (char *) calloc(n, 1), *w = buf; std::vector<char *> av;
  for (auto &s: a) { memcpy(w, s.c_str(), s.size()); av.push_back(w); w += s.size() + 1; }
  return node::Start((int) av.size(), av.data());
}
