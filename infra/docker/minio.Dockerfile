# Both targets use the upstream Linux releases. Verify the pinned bytes before execution.
FROM alpine:3.23 AS client
RUN apk add --no-cache ca-certificates curl
RUN set -eu; \
    case "$(apk --print-arch)" in \
      x86_64) arch=amd64; sha=ac90da87a35641be5a0ac75d49de5161ddb47d629b5ba01261b0ae9e00aea15f ;; \
      aarch64) arch=arm64; sha=61bb88e7435919834478ddd4d405a6de6d2c227079da5e8ee9655147398819a0 ;; \
      ppc64le) arch=ppc64le; sha=cc1bf6e208cb9037d6965a28ae16c6d042a9abb785ac7f79bb33b149381070cb ;; \
      *) echo "Unsupported mc architecture" >&2; exit 1 ;; \
    esac; \
    version=RELEASE.2025-04-16T18-13-26Z; \
    curl -fsSL --proto '=https' --retry 3 --max-time 120 \
      "https://github.com/minio/mc/releases/download/$version/mc.linux-$arch.$version" -o /usr/local/bin/mc; \
    echo "$sha  /usr/local/bin/mc" | sha256sum -c -; \
    chmod 755 /usr/local/bin/mc; \
    mc --version
ENTRYPOINT ["mc"]

FROM client AS server
RUN set -eu; \
    case "$(apk --print-arch)" in \
      x86_64) arch=amd64; sha=53e2a2cb16c5366ea6fbbc479c19ddb4c6a0948273e752f740fb1fbf27bb817c ;; \
      aarch64) arch=arm64; sha=6c2f3142c94240206123177f4ba1e360daa5d1e0a4962e90757ef4f92c3ab57c ;; \
      ppc64le) arch=ppc64le; sha=3e1ed23ce1673c2684d8501bb98017dc6739805eab42968ca1b971e598ae8411 ;; \
      *) echo "Unsupported MinIO architecture" >&2; exit 1 ;; \
    esac; \
    version=RELEASE.2025-04-22T22-12-26Z; \
    curl -fsSL --proto '=https' --retry 3 --max-time 120 \
      "https://github.com/minio/minio/releases/download/$version/minio.linux-$arch.$version" -o /usr/local/bin/minio; \
    echo "$sha  /usr/local/bin/minio" | sha256sum -c -; \
    chmod 755 /usr/local/bin/minio; \
    minio --version
ENTRYPOINT ["minio"]
