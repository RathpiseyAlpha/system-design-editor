// Provider snapshots checked 2026-11-22. Sources and rate basis travel with the editor catalog.
interface InstanceProfile {
  id: string;
  label?: string;
  vcpus: number;
  ramGiB: number;
  cpuBaseline?: number;
  hourlyUsd: number;
  monthlyUsdCap?: number;
}

interface InstanceGroup {
  name: string;
  basis: string;
  source: string;
  sharedCpu?: boolean;
  profiles: InstanceProfile[];
}

type InstanceRow = [size: string, vcpus: number, ramGiB: number, cpuBaseline: number, hourlyUsd: number];
function family(name: string, rows: InstanceRow[]): InstanceGroup {
  return {
    name: `AWS EC2 ${name}`,
    basis: 'Linux On-Demand · N. Virginia',
    source: `https://aws.amazon.com/ec2/instance-types/${name === 'T2' ? 't2' : 't3'}/`,
    profiles: rows.map(([size, vcpus, ramGiB, cpuBaseline, hourlyUsd]) =>
      ({ id: `${name.toLowerCase()}.${size}`, vcpus, ramGiB, cpuBaseline, hourlyUsd })),
  };
}

type VpsRow = [slug: string, label: string, vcpus: number, ramGiB: number, hourlyUsd: number, monthlyUsdCap: number];
function vps(provider: string, group: Omit<InstanceGroup, 'profiles'>, rows: VpsRow[]): InstanceGroup {
  return {
    ...group,
    profiles: rows.map(([slug, label, vcpus, ramGiB, hourlyUsd, monthlyUsdCap]) =>
      ({ id: `${provider}/${slug}`, label, vcpus, ramGiB, hourlyUsd, monthlyUsdCap })),
  };
}

const dropletPricing = 'https://www.digitalocean.com/pricing/droplets';
const linodePricing = 'https://api.linode.com/v4/linode/types?page_size=100';

export const instanceFamilies: InstanceGroup[] = [
  family('T2', [
    ['nano', 1, 0.5, 5, 0.0058], ['micro', 1, 1, 10, 0.0116], ['small', 1, 2, 20, 0.023],
    ['medium', 2, 4, 20, 0.0464], ['large', 2, 8, 30, 0.0928],
    ['xlarge', 4, 16, 22.5, 0.1856], ['2xlarge', 8, 32, 17, 0.3712],
  ]),
  family('T3', [
    ['nano', 2, 0.5, 5, 0.0052], ['micro', 2, 1, 10, 0.0104], ['small', 2, 2, 20, 0.0209],
    ['medium', 2, 4, 20, 0.0418], ['large', 2, 8, 30, 0.0835],
    ['xlarge', 4, 16, 40, 0.167], ['2xlarge', 8, 32, 40, 0.3341],
  ]),
  family('T3a', [
    ['nano', 2, 0.5, 5, 0.0047], ['micro', 2, 1, 10, 0.0094], ['small', 2, 2, 20, 0.0188],
    ['medium', 2, 4, 20, 0.0376], ['large', 2, 8, 30, 0.0752],
    ['xlarge', 4, 16, 40, 0.1504], ['2xlarge', 8, 32, 40, 0.3008],
  ]),
  vps('digitalocean', { name: 'DigitalOcean Basic Droplets', basis: 'Bundled · Basic Regular', source: dropletPricing, sharedCpu: true }, [
    ['basic-1c-512m', 'Basic · 1 vCPU / 512 MiB', 1, 0.5, 0.00595, 4],
    ['s-1vcpu-1gb', 'Basic · 1 vCPU / 1 GiB', 1, 1, 0.00893, 6],
    ['s-1vcpu-2gb', 'Basic · 1 vCPU / 2 GiB', 1, 2, 0.01786, 12],
    ['s-2vcpu-2gb', 'Basic · 2 vCPU / 2 GiB', 2, 2, 0.02679, 18],
    ['s-2vcpu-4gb', 'Basic · 2 vCPU / 4 GiB', 2, 4, 0.03571, 24],
    ['s-4vcpu-8gb', 'Basic · 4 vCPU / 8 GiB', 4, 8, 0.07143, 48],
  ]),
  vps('digitalocean', { name: 'DigitalOcean dedicated Droplets', basis: 'Bundled · Regular dedicated CPU', source: dropletPricing }, [
    ['cpu-2c-4gb', 'CPU-Optimized · 2 vCPU / 4 GiB', 2, 4, 0.0625, 42],
    ['cpu-4c-8gb', 'CPU-Optimized · 4 vCPU / 8 GiB', 4, 8, 0.125, 84],
    ['gp-2c-8gb', 'General Purpose · 2 vCPU / 8 GiB', 2, 8, 0.09375, 63],
    ['gp-4c-16gb', 'General Purpose · 4 vCPU / 16 GiB', 4, 16, 0.1875, 126],
  ]),
  vps('linode', { name: 'Akamai Linode shared CPU', basis: 'Base rate · regional rates vary', source: linodePricing, sharedCpu: true }, [
    ['g6-nanode-1', 'Nanode · 1 GiB', 1, 1, 0.0075, 5],
    ['g6-standard-1', 'Linode · 2 GiB', 1, 2, 0.018, 12],
    ['g6-standard-2', 'Linode · 4 GiB', 2, 4, 0.036, 24],
    ['g6-standard-4', 'Linode · 8 GiB', 4, 8, 0.072, 48],
    ['g6-standard-6', 'Linode · 16 GiB', 6, 16, 0.144, 96],
  ]),
  vps('linode', { name: 'Akamai Linode dedicated CPU', basis: 'Base rate · regional rates vary', source: linodePricing }, [
    ['g6-dedicated-2', 'Dedicated · 4 GiB', 2, 4, 0.054, 36],
    ['g6-dedicated-4', 'Dedicated · 8 GiB', 4, 8, 0.108, 72],
    ['g6-dedicated-8', 'Dedicated · 16 GiB', 8, 16, 0.216, 144],
  ]),
];

const instances = new Map(instanceFamilies.flatMap((group) =>
  group.profiles.map((profile) => [profile.id, { ...profile, basis: group.basis, source: group.source, group: group.name, sharedCpu: !!group.sharedCpu }] as const)));
export const instanceProfile = (id: string | undefined) => id ? instances.get(id) : undefined;
