# tvbox

Μετατρέπει ένα Mac mini 2012 (Debian 13, Intel HD 4000) σε TV box: ανοίγει
κατευθείαν σε μενού πλήρους οθόνης με πλακίδια (Stremio, YouTube, Browser,
Κάμερες, Cosmote TV, Ρυθμίσεις) και χειρίζεται με βελάκια/Enter/Back.

> Σε εξέλιξη. Ολοκληρωμένες φάσεις: **1 (βάση)**.

## Εγκατάσταση

Σε καθαρό Debian 13 (minimal, με SSH server), ως χρήστης `tv` με sudo:

```sh
git clone <repo-url> ~/tvbox
cd ~/tvbox
./install.sh
sudo reboot   # αν το ζητήσει
```

Το `install.sh` μπορεί να ξανατρέξει όσες φορές θέλουμε. Για μία μόνο φάση:
`./install.sh base`.

### Μυστικά

Κανένας κωδικός δεν μπαίνει στο repo.

- **WiFi**: ο NetworkManager τον κρατά στο
  `/etc/NetworkManager/system-connections/` (root, 600). Στο πρώτο τρέξιμο
  μεταφέρεται αυτόματα από το `/etc/network/interfaces` του installer του
  Debian. Αλλιώς: `nmtui`.

## Τι κάνει κάθε φάση

1. **Βάση**: hostname `tvbox`, apt `contrib non-free`, locales `el_GR`,
   driver `wl` (broadcom-sta) για το ενσωματωμένο WiFi BCM4331, δίκτυο σε
   NetworkManager, VA-API (i965, HW decode H.264/MPEG-2), PipeWire.

## Αντιμετώπιση προβλημάτων

### Χάθηκε το δίκτυο / δεν μπαίνω με SSH

Στο πληκτρολόγιο του Mac mini (login ως `tv`):

```sh
nmcli device                         # κατάσταση καρτών
nmcli connection up home-wifi        # επανασύνδεση
sudo nmtui                           # γραφικό μενού δικτύου
```

Το αρχικό `/etc/network/interfaces` υπάρχει ως backup στο
`/root/interfaces.pre-nm.*.bak`.

### Το ενσωματωμένο WiFi δεν εμφανίζεται

```sh
sudo dkms status          # πρέπει: broadcom-sta ... installed
lsmod | grep -E '^(wl|b43) '   # πρέπει να είναι φορτωμένο το wl, όχι το b43
```

Μετά από αναβάθμιση kernel το DKMS ξαναχτίζει το `wl` αυτόματα· χρειάζεται
το `linux-headers-amd64`. Η προειδοποίηση «Unpatched return thunk» στο
`dmesg` είναι ακίνδυνη σε αυτόν τον επεξεργαστή.

### VA-API

`vainfo` → πρέπει να δείχνει `Intel i965 driver ... Ivybridge` και
`VAProfileH264High : VAEntrypointVLD`.
