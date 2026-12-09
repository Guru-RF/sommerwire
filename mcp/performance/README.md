# EFOC29 eight-band replica regression

The hosted workflow makes one `solve` request for each frequency, with `include_bands: false` and an explicit `frequency` in MHz. The replica test in the default MCP suite exercises all eight bands in order over real stdio and Streamable HTTP. It compares each complete result against stock after removing only the two timing fields, `elapsed_ms` and `results[].ms`. [Hosted solve limits](../README.md#http-limits)

The standalone test preserves the earlier workload. A client initializes on replica A, switches to replica B, and requests the RF.Guru EFOC29 flat-top preset with all eight bands in one `solve`. The test keeps the 30-second outer watchdog, performs the original stdio solve followed by the HTTP solve, and checks the eight frequencies and the full untimed result. The HTTP worker retains its 15-second deadline. [Original replica test on PR #117](https://github.com/Guru-RF/sommerwire/blob/806ed3ec3408c396e7b50e66ef03451081c1a017/mcp/test/http.test.js)

From the repository root with the development dependencies installed from `mcp/package-lock.json`, run

```sh
node --test mcp/performance/efoc29-eight-band.mjs
```

Record the exit, elapsed time, Node version, CPU quota and image for each run. A timeout or worker refusal produces a nonzero exit. The local release comparison used one CPU and 1 GiB of memory. Both stock and the catalog candidate hit the HTTP worker deadline when HTTP ran first under Node 24 and Node 26. One separate Node 26 HTTP call returned in 14.844 seconds. The full sequence on that run took 31.251 seconds. This single-request case remains a performance regression tracked separately from the supported one-band workflow.

## Reference data

The single-band hashes in the default test come from the stock `24889655981b72931a61b065402b0bb7c26d42e6` SDK responses. The qualification receipt containing the eight stock hashes has SHA-256 `a3a28d66ef3d4aa6bfc3e1ca9ae13c0e09d74800f9e567a103bf285c6a1e262f`. The four-run deadline comparison has receipt SHA-256 `a9bed3a7ef68cae87f96e4d005945b763d7aaaa86072e2a250cf37d5a5ec0911`. The original PR test file has SHA-256 `8a07e88f287d5aa6c57b173769c71608de45138ada11d5e81699af9dc7fcdee2`. [Stock solver and tool contract](https://github.com/Guru-RF/sommerwire/tree/24889655981b72931a61b065402b0bb7c26d42e6/mcp)
