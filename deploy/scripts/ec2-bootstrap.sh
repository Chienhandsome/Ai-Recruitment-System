#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 (arm64) EC2 host. Run as the ubuntu user:
#   curl -fsSL <raw url> | bash     or     bash deploy/scripts/ec2-bootstrap.sh
set -euo pipefail

# 2 GB swap: the t4g.small host has only 2 GB RAM; swap absorbs spikes and image builds.
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
  echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swap.conf
  sudo sysctl -p /etc/sysctl.d/99-swap.conf
fi

# Docker Engine + compose plugin (official convenience script).
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

# Small tools: git, AWS CLI (backups to S3), unattended security updates.
sudo apt-get update
sudo apt-get install -y git unzip unattended-upgrades
if ! command -v aws >/dev/null; then
  tmp=$(mktemp -d)
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o "$tmp/awscli.zip"
  unzip -q "$tmp/awscli.zip" -d "$tmp"
  sudo "$tmp/aws/install"
  rm -rf "$tmp"
fi

# Docker logs are capped per container in compose; also cap the build cache.
sudo mkdir -p /etc/docker
echo '{ "builder": { "gc": { "enabled": true, "defaultKeepStorage": "5GB" } } }' | sudo tee /etc/docker/daemon.json
sudo systemctl restart docker

echo "Done. Log out and back in (docker group), then clone the repo and follow deploy/README.md."
