def segment_for_time(t, durations):
    if t < 0:
        return None

    position_ms = round(t * 1000)
    end_ms = 0
    for index, duration in enumerate(durations):
        end_ms += round(duration * 1000)
        if position_ms < end_ms:
            return index

    return None
