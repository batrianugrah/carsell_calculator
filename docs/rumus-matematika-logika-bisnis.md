# AutoPrice Pro — Rumus Matematika & Logika Bisnis

Semua perhitungan wajib menggunakan **`decimal.js`** dengan pembulatan uang ke kelipatan `rounding_step_amount` ($s = \text{Rp500.000}$) dan angsuran ke kelipatan Rp1.000.

**Aturan pembulatan (mengikat):**

* $\text{ceil}_s(x)$ = pembulatan **ke atas** ke kelipatan $s$ (`Decimal.ROUND_CEIL`). Konsekuensinya margin realisasi **tidak pernah di bawah** target margin.
* $\text{floor}_s(x)$ = pembulatan **ke bawah** ke kelipatan $s$ (`Decimal.ROUND_FLOOR`), khusus harga beli maksimal.
* Nominal PPN, premi asuransi, dan takaful dibulatkan ke Rupiah penuh (`ROUND_HALF_UP`).
* Pembulatan dilakukan **per lapis**: *Listing Price* dihitung dari *Target Net* yang **sudah** dibulatkan.

## 1. HPP & Daily Holding Cost

$$
\text{DailyHoldingRate} = \frac{\text{monthly\_fixed\_overhead}}{\text{average\_stock\_capacity} \times 30}
$$

$$
\text{HoldingCost} = \text{stock\_age\_days} \times \text{DailyHoldingRate}
$$

$$
\text{TotalHPP} = \text{HargaBeli} + \text{Rekondisi} + \text{Pajak/Surat} + \text{KomisiPerantara} + \text{HoldingCost}
$$

## 2. Pajak PPN Kendaraan Bekas (PMK No. 11 Tahun 2025)

* **Non-PKP:** $t_{\text{PPN}} = 0$
* **PKP:** $t_{\text{PPN}} = 0{,}011$ (1,1% dari harga jual)

## 3. Harga 4 Lapis (*Pricing Snapshots*)

1. **Hard Floor (Impas):** $\text{ceil}_s\left(\frac{\text{TotalHPP}}{1 - t_{\text{PPN}}}\right)$
2. **Target Net (Batas Nego Mandiri Sales):** $\text{ceil}_s\left(\frac{\text{TotalHPP}}{1 - m - t_{\text{PPN}}}\right)$ *(default $m = 0{,}05$)*
3. **Listing Price (Harga Iklan):** $\text{ceil}_s\left(\text{TargetNet} \times (1 + b)\right)$ *(default $b = 0{,}035$)*
4. **Clearance Price (Likuidasi):** $\text{ceil}_s\left(\frac{\text{TotalHPP}}{1 - 0{,}01 - t_{\text{PPN}}}\right)$

`min_autonomous_nego_price` = `target_net_price`.

## 4. Forward Deal Predictor (Contoh Beli Rp130.000.000)

Asumsi: beli Rp130 jt, rekondisi Rp5 jt, pajak Rp1,5 jt, komisi perantara Rp1 jt, holding 30 hr × Rp50 rb (Rp1,5 jt; overhead Rp30 jt / (20 unit × 30)) → **Total HPP = Rp139.000.000**.

Laba bersih skenario = $\text{Net} - (\text{Net} \times t_{\text{PPN}}) - \text{TotalHPP}$.

| Skenario | Non-PKP: Net / Iklan / Laba | PKP 1,1%: Net / Iklan / Laba |
| --- | --- | --- |
| Cepat Laku (3,5%) | Rp144.500.000 / Rp150.000.000 / Rp5.500.000 | Rp146.000.000 / Rp151.500.000 / Rp5.394.000 |
| Optimal (5,0%) | Rp146.500.000 / Rp152.000.000 / Rp7.500.000 | Rp148.500.000 / Rp154.000.000 / Rp7.866.500 |
| Margin Tinggi (7,5%) | Rp150.500.000 / Rp156.000.000 / Rp11.500.000 | Rp152.500.000 / Rp158.000.000 / Rp11.822.500 |

Hard Floor Non-PKP = Rp139.000.000; PKP = Rp141.000.000. Clearance Non-PKP = Rp140.500.000; PKP = Rp142.000.000 (139 jt / 0,979 = Rp141.981.614 → ceil).

Skenario ke-4 (**Kredit Konvensional + Refund**) memakai harga cash = Harga Iklan Optimal dan rumus §5.

* **Kelayakan Pasar:**
  * `GREEN`: `hargaIklanOptimal <= marketListingRef`
  * `YELLOW`: `hargaNetOptimal <= marketListingRef < hargaIklanOptimal`
  * `RED`: `hargaNetOptimal > marketListingRef`

## 5. Kredit Konvensional (Closed-Form Anti-Loop)

Dengan $\alpha$ = rasio refund dikonversi ke diskon OTR (`max_otr_discount_pct / 100`), $d$ = rasio DP, $R_{\text{fix}}$ = refund tetap, $R_{\text{pct}}$ = refund % dari Pokok Hutang (PH):

$$
P_{\text{OTR}}^{*} = \frac{P_{\text{cash}} - \alpha R_{\text{fix}}}{1 + \alpha R_{\text{pct}}(1 - d)}, \qquad P_{\text{OTR}} = \text{ceil}_s(P_{\text{OTR}}^{*})
$$

$$
\text{DP} = P_{\text{OTR}} \cdot d, \quad \text{PH} = P_{\text{OTR}} - \text{DP}, \quad R_{\text{gross}} = R_{\text{fix}} + R_{\text{pct}} \cdot \text{PH}
$$

$$
I_{\text{total}} = \text{PH} \cdot r_{\text{flat}} \cdot (n/12), \quad C = \text{ceil}_{1000}\left(\frac{\text{PH} + I_{\text{total}}}{n}\right)
$$

$$
\text{Premi} = P_{\text{OTR}} \cdot \frac{\text{insurance\_rate\_pct}}{100}, \quad \text{TDP}_{\text{ADDM}} = \text{DP} + C + \text{Admin} + \text{Premi}
$$

$$
\Pi_{\text{net}} = P_{\text{OTR}} - (P_{\text{OTR}} \cdot t_{\text{PPN}}) - \text{TotalHPP} + R_{\text{gross}} - \text{KomisiSales} - \text{BonusAging}
$$

**Guardrail (mengikat):** laba **tanpa refund** $\Pi_{\text{net}} - R_{\text{gross}} \ge 1\% \times P_{\text{OTR}}$. Jika gagal → `MARGIN_BELOW_GUARDRAIL` (422). Hanya `OWNER` yang boleh melanjutkan, dan tetap tidak boleh di bawah `hard_floor_price`.

**Contoh angka uji (wajib dipakai unit test):** $P_{\text{cash}}$ = Rp152.000.000, TotalHPP = Rp139.000.000, $\alpha = 0{,}5$, $d = 0{,}25$, $R_{\text{fix}}$ = Rp1.000.000, $R_{\text{pct}} = 0{,}05$, $r_{\text{flat}} = 0{,}065$, $n = 36$, Admin = Rp2.500.000, `insurance_rate_pct` = 2,5, KomisiSales = Rp1.000.000, BonusAging = 0.

| Besaran | Hasil |
| --- | --- |
| $P_{\text{OTR}}^{*}$ | Rp148.711.656,44 |
| $P_{\text{OTR}}$ | **Rp149.000.000** |
| DP / PH | Rp37.250.000 / Rp111.750.000 |
| $R_{\text{gross}}$ | **Rp6.587.500** |
| $I_{\text{total}}$ / Angsuran $C$ | Rp21.791.250 / **Rp3.710.000** |
| Premi / TDP | Rp3.725.000 / **Rp47.185.000** |
| $\Pi_{\text{net}}$ Non-PKP | **Rp15.587.500** (tanpa refund Rp9.000.000 ≥ Rp1.490.000 ✓) |
| $\Pi_{\text{net}}$ PKP 1,1% | **Rp13.948.500** (PPN Rp1.639.000; tanpa refund Rp7.361.000 ✓) |

## 6. Kredit Syariah (*Murabahah*)

* **Anti-*double pricing*:** $P_{\text{pokok}} = P_{\text{cash}}$, $R_{\text{gross}} = 0$, $\alpha = 0$.
* $\text{DP} = P_{\text{pokok}} \cdot d_{\text{syariah}}$, $\text{PP} = P_{\text{pokok}} - \text{DP}$.
* $M_{\text{total}} = \text{PP} \cdot m_{\text{eq}} \cdot (n/12)$ *(dikonversi menjadi nominal Rupiah pasti di awal akad)*.
* $P_{\text{akad}} = P_{\text{pokok}} + M_{\text{total}}$, $C_{\text{syariah}} = \text{ceil}_{1000}\left(\frac{\text{PP} + M_{\text{total}}}{n}\right)$.
* $\text{Takaful} = P_{\text{pokok}} \cdot \frac{\text{insurance\_rate\_pct}}{100}$, $\text{TDP}_{\text{syariah}} = \text{DP} + \text{Admin} + \text{Takaful}$.
* $\Pi_{\text{net}} = P_{\text{pokok}} - (P_{\text{pokok}} \cdot t_{\text{PPN}}) - \text{TotalHPP} - \text{KomisiSales} - \text{BonusAging}$.

**Contoh angka uji:** $P_{\text{pokok}}$ = Rp152.000.000, $d_{\text{syariah}} = 0{,}30$, $m_{\text{eq}} = 0{,}07$, $n = 36$, Admin = Rp2.500.000, `insurance_rate_pct` = 2,5, TotalHPP = Rp139.000.000, KomisiSales = Rp1.000.000.

| Besaran | Hasil |
| --- | --- |
| DP / PP | Rp45.600.000 / Rp106.400.000 |
| $M_{\text{total}}$ | Rp22.344.000 |
| $P_{\text{akad}}$ | **Rp174.344.000** |
| Angsuran $C_{\text{syariah}}$ | **Rp3.577.000** |
| Takaful / TDP | Rp3.800.000 / **Rp51.900.000** |
| $\Pi_{\text{net}}$ Non-PKP / PKP 1,1% | **Rp12.000.000** / **Rp10.328.000** |

## 7. Trade-In & *Over-Allowance*

$$
P_{\text{beli,B}}^{\max} = \text{floor}_s\left(P_{\text{net\_pasar,B}} - M_{\text{target,B}} - \text{PPN}_B - C_{\text{rekondisi,B}} - C_{\text{pajak,B}} - C_{\text{holding,B}} - C_{\text{risiko,B}}\right)
$$

dengan $M_{\text{target,B}} = P_{\text{net\_pasar,B}} \times m$ (nominal Rupiah dari target margin) dan $\text{PPN}_B = P_{\text{net\_pasar,B}} \times t_{\text{PPN}}$.

$$
O_B = \max(0,\ P_{\text{beli,B}} - P_{\text{beli,B}}^{\max})
$$

* Jika $O_B > 0$, wajib otorisasi `OWNER` (`TRADE_IN_OVERALLOWANCE`) — RPC hanya mengeksekusi bila aktor ber-role `OWNER`.
* Laba efektif = $\Pi_A - O_B$. PPN penjualan Unit A tetap dihitung dari **full `deal_price` Unit A**.
* **Anti hitung ganda:** modal (`acquisition_cost`) Unit B dicatat sebesar $\min(P_{\text{beli,B}}, P_{\text{beli,B}}^{\max})$. Selisih $O_B$ sudah dibebankan ke laba Unit A, sehingga tidak boleh menaikkan HPP & harga jual Unit B. Nilai tukar sebenarnya tetap tersimpan di `acquisition_inspections.actual_buying_price`.
* **Unit A berstatus `BOOKED`:** trade-in hanya boleh jika permintaan menyertakan `booking_transaction_id` milik booking aktif unit tersebut. Baris booking itu dikonversi menjadi transaksi `SOLD` (uang booking tetap tercatat), bukan membuat transaksi baru.
