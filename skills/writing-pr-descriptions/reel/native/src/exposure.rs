pub fn add(sums: &mut [u32], sample: &[u8], row: usize, pitch: usize) {
    for (dst, src) in sums.chunks_exact_mut(row).zip(sample.chunks_exact(pitch)) {
        for (sum, byte) in dst.iter_mut().zip(src) {
            *sum += u32::from(*byte);
        }
    }
}

pub fn resolve(pixels: &mut [u8], sums: &[u32], count: u32) {
    for (byte, sum) in pixels.iter_mut().zip(sums) {
        *byte = ((sum + count / 2) / count) as u8;
    }
}

#[test]
fn averages_samples_in_top_down_order_without_padding() {
    let mut sums = [0; 8];
    let mut pixels = [0; 8];
    add(&mut sums, &[255, 0, 0, 255, 99, 10, 15, 28, 255, 99], 4, 5);
    add(&mut sums, &[0, 255, 0, 255, 99, 10, 15, 28, 255, 99], 4, 5);
    resolve(&mut pixels, &sums, 2);
    assert_eq!(pixels, [128, 128, 0, 255, 10, 15, 28, 255]);
}
