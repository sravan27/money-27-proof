def count_lost(seqs: list) -> int:
    if not seqs:
        return 0

    modulus = 1 << 16
    highest = lowest = seqs[0]
    received = {highest}

    for seq in seqs[1:]:
        cycle_start = highest - highest % modulus
        extended = cycle_start + seq
        forward = (extended - highest) % modulus

        if extended < highest and forward <= 3000:
            extended += modulus
        elif extended > highest and modulus - forward <= 100:
            extended -= modulus

        received.add(extended)
        highest = max(highest, extended)
        lowest = min(lowest, extended)

    return max(0, highest - lowest + 1 - len(received))
