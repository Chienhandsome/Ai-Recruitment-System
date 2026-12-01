# SmartCA trust roots (host-only)

Mounted read-only into core-service at `/app/smartca` (see `deploy/docker-compose.prod.yml`).

Put the VNPT CA chain that issues the SmartCA certificates here as **`trust-roots.pem`**
(one or more `-----BEGIN CERTIFICATE-----` blocks). `SMARTCA_TRUST_ROOTS` defaults to
`/app/smartca/trust-roots.pem`.

- Get the chain from VNPT (partner portal / support), or export it from a certificate the
  SmartCA test account actually issued. The test gateway (`rmgateway.vnptit.vn`) may use
  a different CA than production — confirm with VNPT.
- `*.pem` here is git-ignored; the deploy rsync does not delete it.
- Without this file the gateway still turns on, but every signature fails at the PDF
  check with 503 "Không xác thực được đầy đủ chữ ký trong PDF SmartCA."
