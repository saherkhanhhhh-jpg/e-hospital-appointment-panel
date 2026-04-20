/*
 * Optional native helpers for queue ETA / weighted calculations.
 * Build (Windows, MSVC): cl /LD queue_opt.c /Fequeue_opt.dll
 * Build (GCC): gcc -shared -fPIC -o libqueue_opt.so queue_opt.c
 */
#include <stdint.h>

#ifdef _WIN32
#define EXPORT __declspec(dllexport)
#else
#define EXPORT
#endif

/* Weighted sum: sum(weights[i] * values[i]) — used for batch ETA estimates */
EXPORT int64_t queue_weighted_sum(const int32_t *weights, const int32_t *values, int32_t n)
{
    int64_t s = 0;
    int32_t i;
    for (i = 0; i < n; i++) {
        s += (int64_t)weights[i] * (int64_t)values[i];
    }
    return s;
}

/* Sort key: higher priority first, then lower queue_number (lexicographic compare on pair) */
EXPORT int32_t queue_compare_priority(int32_t prio_a, int32_t qn_a, int32_t prio_b, int32_t qn_b)
{
    if (prio_a != prio_b)
        return (prio_a > prio_b) ? 1 : -1;
    if (qn_a < qn_b) return -1;
    if (qn_a > qn_b) return 1;
    return 0;
}
