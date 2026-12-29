def count_lost(seqs: list) -> int:
    if not seqs:
        return 0

    modulus = 1 << 16
    highest = seqs[0]
    received = {highest}
    for sequence in seqs[1:]:
        forward = (sequence - highest) % modulus
        if forward <= 3000:
            extended = highest + forward
        elif modulus - forward <= 100:
            extended = highest + forward - modulus
        else:
            extended = highest - highest % modulus + sequence

        received.add(extended)
        highest = max(highest, extended)

    return highest - min(received) + 1 - len(received)
