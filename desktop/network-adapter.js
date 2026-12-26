// Windows also uses names such as "VMware Network Adapter VMnet8".
// Keep advertised addresses and the discovery sockets on the same adapters.
module.exports = function isVirtualAdapter(name) {
 return /^(utun|tun|tap|wg|tailscale|vEthernet|vmnet|vbox|bridge|docker|ppp)|vpn|virtual|zerotier|wireguard|\bvmnet\d+\b|^vmware network adapter\b/i.test(name)
}
